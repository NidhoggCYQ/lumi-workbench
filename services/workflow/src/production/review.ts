import { createHash } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { link, lstat, mkdir, readdir, unlink } from 'node:fs/promises';
import path from 'node:path';
import { DEFAULT_PUBLISH_ACCOUNTS, PublishAccounts, VideoReview } from '../../../../packages/contracts/src/video-publishing.js';
import { VideoJobId } from '../../../../packages/contracts/src/video-qc.js';
import { DailySync } from '../../../../packages/contracts/src/daily.js';
import type { Ledger } from '../db/client.js';
import { videoCoverStem } from './naming.js';

type FileMove = { from: string; to: string; hash: string };
type Derivative = FileMove & { kind: string; bytes: number };
type Move = {
  action: 'approve' | 'discard';
  account: string | null;
  watched: boolean;
  heard: boolean;
  basePath: string;
  video: FileMove;
  cover: FileMove | null;
  daily?: {
    priorPath: string;
    priorCoverPath: string | null;
    revision: number;
    detectedDiscard: boolean;
    derivatives: Derivative[];
    pairedCovers: FileMove[];
  };
};
type MoveRecord = { jobId: string; phase: 'PREPARED' | 'COMMITTED'; data: string };

const DERIVATIVE_KINDS = ['修复', '剪辑'] as const;
const SUFFIX_RE = /^[\p{L}\p{N}][\p{L}\p{N}_-]{0,19}$/u;

async function fileOrNull(file: string) {
  try {
    return await lstat(file);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null;
    throw error;
  }
}

async function digest(file: string) {
  if (!(await fileOrNull(file))?.isFile()) throw new Error('VIDEO_REVIEW_FILE_CHANGED');
  const hash = createHash('sha256');
  for await (const chunk of createReadStream(file)) hash.update(chunk);
  return hash.digest('hex');
}

async function verify(file: string, hash: string) {
  if ((await digest(file)) !== hash) throw new Error('VIDEO_REVIEW_FILE_CHANGED');
}

async function cleanMove(file: FileMove, committed: boolean) {
  if (file.from === file.to) return;
  const keep = committed ? file.to : file.from;
  const remove = committed ? file.from : file.to;
  if (committed) await verify(keep, file.hash);
  const [keeper, duplicate] = await Promise.all([fileOrNull(keep), fileOrNull(remove)]);
  if (keeper?.isFile() && duplicate?.isFile() && duplicate.dev === keeper.dev && duplicate.ino === keeper.ino) {
    await unlink(remove);
  }
}

function files(move: Move) {
  return [move.video, ...(move.cover ? [move.cover] : []), ...(move.daily?.derivatives ?? []), ...(move.daily?.pairedCovers ?? [])];
}

async function checkedFolder(folder: string) {
  const existing = await fileOrNull(folder);
  if (existing && (!existing.isDirectory() || existing.isSymbolicLink())) throw new Error('VIDEO_REVIEW_FOLDER_INVALID');
  if (!existing) await mkdir(folder);
}

/** Matches `<base>-<kind>`, `<base>-<kind>-<suffix>`, and reverse-order `<base>-<suffix>-<kind>`. */
function matchDerivativeKind(fileName: string, baseName: string, knownSuffixes: Set<string>): string | undefined {
  for (const kind of DERIVATIVE_KINDS) {
    const forwardPrefix = baseName + '-' + kind;
    if (fileName === forwardPrefix) return kind;
    if (fileName.startsWith(forwardPrefix + '-')) {
      const suffix = fileName.slice(forwardPrefix.length + 1);
      if (knownSuffixes.has(suffix) || SUFFIX_RE.test(suffix)) return kind;
    }
    const reversePrefix = baseName + '-';
    const reverseSuffix = '-' + kind;
    if (fileName.startsWith(reversePrefix) && fileName.endsWith(reverseSuffix)) {
      const middle = fileName.slice(reversePrefix.length, fileName.length - reverseSuffix.length);
      if (middle && !DERIVATIVE_KINDS.includes(middle as (typeof DERIVATIVE_KINDS)[number]) && (knownSuffixes.has(middle) || SUFFIX_RE.test(middle))) {
        return kind;
      }
    }
  }
  return undefined;
}

async function planDailyMove(
  job: {
    filePath: string;
    sequenceNo?: number | null;
    reviewBasePath: string | null;
    reviewAccount: string | null;
    reviewStatus: string | null;
    sha256: string;
    coverPath: string | null;
  },
  control: { revision: number; progress: string | null; account: string | null } | undefined,
  configuredSuffixes: string[],
  priorDerivatives: { kind: string; filePath: string }[],
): Promise<Move> {
  const basePath = job.reviewBasePath ?? job.filePath;
  const base = path.parse(basePath);
  if (!path.isAbsolute(basePath) || !/^\d+-.+-v[1-9]\d*$/i.test(base.name)) throw new Error('DAILY_FILENAME_UNVERIFIED');
  if (!(await fileOrNull(base.dir))?.isDirectory()) throw new Error('VIDEO_REVIEW_FOLDER_INVALID');
  const originalDir = path.join(base.dir, '原片');
  const discardDir = path.join(base.dir, '废片');
  await checkedFolder(originalDir);
  await checkedFolder(discardDir);
  const folders = [base.dir, originalDir, discardDir];
  const account = control ? control.account : job.reviewAccount;

  const knownSuffixes = new Set<string>();
  for (const value of [
    job.reviewAccount,
    account,
    ...configuredSuffixes,
    ...DEFAULT_PUBLISH_ACCOUNTS.map((entry) => entry.suffix),
  ]) {
    if (value) knownSuffixes.add(value);
  }
  const currentName = path.parse(job.filePath).name;
  if (currentName.startsWith(base.name + '-')) {
    const tail = currentName.slice(base.name.length + 1);
    if (tail && !DERIVATIVE_KINDS.includes(tail as (typeof DERIVATIVE_KINDS)[number])) knownSuffixes.add(tail);
  }

  const suffixes = ['', ...[...knownSuffixes].map((value) => '-' + value)];
  const rawPaths = folders.flatMap((dir) => suffixes.map((suffix) => path.join(dir, base.name + suffix + base.ext)));
  const actualSources: string[] = [];
  for (const file of rawPaths) {
    if ((await fileOrNull(file))?.isFile()) actualSources.push(file);
  }
  // Fallback: locate a renamed raw file with an older removed suffix by exact SHA-256 verification.
  if (!actualSources.length) {
    const extLower = base.ext.toLowerCase();
    for (const dir of folders) {
      for (const item of await readdir(dir, { withFileTypes: true })) {
        if (!item.isFile()) continue;
        const parsed = path.parse(item.name);
        if (parsed.ext.toLowerCase() !== extLower) continue;
        if (!parsed.name.startsWith(base.name + '-')) continue;
        if (matchDerivativeKind(parsed.name, base.name, knownSuffixes)) continue;
        const extra = parsed.name.slice(base.name.length + 1);
        if (!SUFFIX_RE.test(extra)) continue;
        const full = path.join(dir, item.name);
        if ((await digest(full)) === job.sha256) actualSources.push(full);
      }
    }
  }
  if (actualSources.length !== 1) throw new Error(actualSources.length ? 'DAILY_AMBIGUOUS_FILES' : 'VIDEO_REVIEW_FILE_CHANGED');
  const from = actualSources[0]!;
  await verify(from, job.sha256);

  const candidates: { from: string; kind: string }[] = [];
  for (const dir of folders) {
    for (const item of await readdir(dir, { withFileTypes: true })) {
      const file = path.parse(item.name);
      if (!item.isFile() || !/^(\.mp4|\.mov|\.m4v|\.webm)$/i.test(file.ext)) continue;
      const kind = matchDerivativeKind(file.name, base.name, knownSuffixes);
      if (kind) candidates.push({ from: path.join(dir, item.name), kind });
    }
  }
  if (new Set(candidates.map(({ kind }) => kind)).size !== candidates.length) throw new Error('DAILY_AMBIGUOUS_FILES');

  const rawMovedToDiscard = path.dirname(from) === discardDir && path.dirname(job.filePath) !== discardDir;
  const derivativeMovedToDiscard = candidates.some((candidate) => {
    if (path.dirname(candidate.from) !== discardDir) return false;
    const prior = priorDerivatives.find((entry) => entry.kind === candidate.kind);
    if (prior) return path.dirname(prior.filePath) !== discardDir;
    return job.reviewStatus !== 'DISCARDED';
  });
  const detectedDiscard = rawMovedToDiscard || derivativeMovedToDiscard;
  const discard = detectedDiscard || control?.progress === 'discarded' || (job.reviewStatus === 'DISCARDED' && !account);
  const publishAccount = discard ? null : account;
  const tail = publishAccount ? '-' + publishAccount : '';

  // Archive raw video into 原片/ whenever an edited/fixed derivative exists (even before selecting a publish account).
  const rawDir = discard ? discardDir : candidates.length ? originalDir : base.dir;
  const rawTarget = path.join(rawDir, base.name + (rawDir === base.dir ? tail : '') + base.ext);
  const derivatives: Derivative[] = [];
  const pairedCovers: FileMove[] = [];
  for (const candidate of candidates) {
    const file = path.parse(candidate.from);
    const targetDir = discard ? discardDir : base.dir;
    const name = base.name + '-' + candidate.kind + tail;
    derivatives.push({
      ...candidate,
      to: path.join(targetDir, name + file.ext),
      hash: await digest(candidate.from),
      bytes: (await lstat(candidate.from)).size,
    });
    const matches = [];
    for (const ext of ['.jpg', '.png', '.webp']) {
      const cover = path.join(file.dir, file.name + ext);
      if ((await fileOrNull(cover))?.isFile()) matches.push({ cover, ext });
    }
    if (matches.length > 1) throw new Error('DAILY_AMBIGUOUS_FILES');
    if (matches[0]) {
      const { cover, ext } = matches[0];
      pairedCovers.push({ from: cover, to: path.join(targetDir, name + ext), hash: await digest(cover) });
    }
  }

  let cover: FileMove | null = null;
  if (job.coverPath) {
    const coverExt = path.extname(job.coverPath);
    const coverBase = videoCoverStem(basePath, job.sequenceNo);
    const coverCandidates = [
      job.coverPath,
      path.join(base.dir, coverBase + tail + coverExt),
      path.join(base.dir, coverBase + coverExt),
      path.join(path.dirname(from), path.parse(from).name + coverExt),
      path.join(discardDir, path.basename(job.coverPath)),
      path.join(discardDir, coverBase + coverExt),
    ];
    let coverFrom = job.coverPath;
    for (const candidate of coverCandidates) {
      if ((await fileOrNull(candidate))?.isFile()) {
        coverFrom = candidate;
        break;
      }
    }
    const coverDir = discard ? discardDir : base.dir;
    const coverTargetName = discard ? coverBase : coverBase + tail;
    cover = {
      from: coverFrom,
      to: path.join(coverDir, coverTargetName + coverExt),
      hash: await digest(coverFrom),
    };
  }

  return {
    action: discard ? 'discard' : 'approve',
    account: publishAccount,
    watched: false,
    heard: false,
    basePath,
    video: { from, to: rawTarget, hash: job.sha256 },
    cover,
    daily: {
      priorPath: job.filePath,
      priorCoverPath: job.coverPath,
      revision: control?.revision ?? 0,
      detectedDiscard,
      derivatives,
      pairedCovers,
    },
  };
}

export function videoReview(ledger: Ledger) {
  const busy = new Set<string>();
  const accounts = () => ledger.call<ReturnType<typeof PublishAccounts.parse>>('video.publishAccounts');
  const clear = (jobId: string, phase: MoveRecord['phase'], code?: string) => ledger.call('video.clearReviewMove', { jobId, phase, code });

  async function recover() {
    const pending = await ledger.call<MoveRecord[]>('video.reviewMoves');
    for (const record of pending) {
      try {
        const move = JSON.parse(record.data) as Move;
        for (const file of files(move)) await cleanMove(file, record.phase === 'COMMITTED');
        await clear(record.jobId, record.phase, 'PROCESS_INTERRUPTED');
      } catch {
        // Keep the intent for recovery if either path is unavailable or changed.
      }
    }
  }

  async function executeMove(jobId: string, move: Move) {
    await verify(move.video.from, move.video.hash);
    const affected = files(move);
    for (const file of affected) {
      if (file.from !== file.to && (await fileOrNull(file.to))) throw new Error('VIDEO_REVIEW_FILE_EXISTS');
    }
    await ledger.call('video.beginReviewMove', { jobId, move });
    const created: FileMove[] = [];
    try {
      for (const file of affected) {
        if (file.from !== file.to) {
          try {
            await link(file.from, file.to);
            created.push(file);
          } catch (error) {
            if ((error as NodeJS.ErrnoException).code === 'EEXIST') throw new Error('VIDEO_REVIEW_FILE_EXISTS');
            throw error;
          }
        }
        await verify(file.to, file.hash);
      }
    } catch (error) {
      for (const file of created) await cleanMove(file, false);
      await clear(jobId, 'PREPARED', error instanceof Error ? error.message : 'VIDEO_REVIEW_FAILED');
      throw error;
    }
    const updated = await ledger.call('video.commitReviewMove', { jobId });
    try {
      for (const file of affected) await cleanMove(file, true);
      await clear(jobId, 'COMMITTED');
    } catch {
      // The verified new file is current. Retain the intent to retry cleanup on next start.
    }
    return updated;
  }

  async function review(raw: unknown) {
    const input = VideoReview.parse(raw);
    if (input.action === 'approve' && (!input.watched || !input.heard)) throw new Error('VIDEO_REVIEW_INCOMPLETE');
    const { jobId } = input;
    if (busy.has(jobId)) throw new Error('VIDEO_REVIEW_BUSY');
    busy.add(jobId);
    try {
      const job = await ledger.call('video.getJob', { jobId });
      if (job.state !== 'SAVED' || !job.filePath || !job.sha256) throw new Error('VIDEO_JOB_NOT_SAVED');
      const account = input.action === 'approve' ? input.account : job.reviewAccount;
      if (input.action === 'approve' && !(await accounts()).accounts.some(({ suffix }) => suffix === account)) {
        throw new Error('VIDEO_REVIEW_ACCOUNT_UNKNOWN');
      }
      const basePath = job.reviewBasePath ?? job.filePath;
      const base = path.parse(basePath);
      const dir = input.action === 'approve' ? base.dir : path.join(base.dir, '废片');
      const target = path.join(dir, base.name + (account ? '-' + account : '') + base.ext);
      const coverBase = videoCoverStem(basePath, job.sequenceNo);
      const coverPath =
        job.coverPath && path.join(dir, coverBase + (input.action === 'approve' && account ? '-' + account : '') + '.jpg');
      const cover = coverPath ? { from: job.coverPath, to: coverPath, hash: await digest(job.coverPath) } : null;
      const move: Move = {
        action: input.action,
        account,
        watched: input.watched,
        heard: input.heard,
        basePath,
        video: { from: job.filePath, to: target, hash: job.sha256 },
        cover,
      };
      if (input.action === 'discard') {
        await mkdir(dir, { recursive: true });
        if (!(await lstat(dir)).isDirectory()) throw new Error('VIDEO_REVIEW_FOLDER_INVALID');
      }
      return await executeMove(jobId, move);
    } finally {
      busy.delete(jobId);
    }
  }

  async function organize(raw: unknown) {
    const { projectId, rows } = DailySync.parse(raw);
    const configuredSuffixes = (await accounts()).accounts.map(({ suffix }) => suffix);
    const targets = await Promise.all(rows.map((row) => ledger.call('video.dailyOne', { projectId, ...row })));
    const results: { quoteId: string; itemNo: number; status: 'updated' | 'skipped' | 'error'; code?: string }[] = [];
    for (const [index, target] of targets.entries()) {
      const key = rows[index]!;
      const { job, control, derivatives } = target;
      if (job?.state !== 'SAVED' || !job.filePath || !job.sha256) {
        results.push({ ...key, status: 'skipped' });
        continue;
      }
      if (busy.has(job.id)) {
        results.push({ ...key, status: 'error', code: 'VIDEO_REVIEW_BUSY' });
        continue;
      }
      busy.add(job.id);
      try {
        const move = await planDailyMove(job, control, configuredSuffixes, derivatives ?? []);
        await executeMove(job.id, move);
        results.push({ ...key, status: 'updated' });
      } catch (error) {
        results.push({ ...key, status: 'error', code: error instanceof Error ? error.message : 'DAILY_UPDATE_FAILED' });
      } finally {
        busy.delete(job.id);
      }
    }
    return { results };
  }

  return {
    accounts,
    recover,
    review,
    organize,
    saveAccounts: (raw: unknown) => ledger.call('video.savePublishAccounts', PublishAccounts.parse(raw)),
    record: (raw: unknown) => ledger.call('video.reviewRecord', VideoJobId.parse(raw)),
  };
}
