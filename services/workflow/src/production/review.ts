import { createHash } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { link, lstat, mkdir, unlink } from 'node:fs/promises';
import path from 'node:path';
import { PublishAccounts, VideoReview } from '../../../../packages/contracts/src/video-publishing.js';
import { VideoJobId } from '../../../../packages/contracts/src/video-qc.js';
import type { Ledger } from '../db/client.js';

type FileMove = { from: string; to: string; hash: string };
type Move = {
  action: 'approve' | 'discard';
  account: string | null;
  watched: boolean;
  heard: boolean;
  basePath: string;
  video: FileMove;
  cover: FileMove | null;
};
type MoveRecord = { jobId: string; phase: 'PREPARED' | 'COMMITTED'; data: string };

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
  return move.cover ? [move.video, move.cover] : [move.video];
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
      const coverPath = job.coverPath && path.join(dir, path.parse(target).name + '.jpg');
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
      await verify(move.video.from, move.video.hash);
      if (input.action === 'discard') {
        await mkdir(dir, { recursive: true });
        if (!(await lstat(dir)).isDirectory()) throw new Error('VIDEO_REVIEW_FOLDER_INVALID');
      }
      for (const file of files(move)) {
        if (file.from !== file.to && (await fileOrNull(file.to))) throw new Error('VIDEO_REVIEW_FILE_EXISTS');
      }
      await ledger.call('video.beginReviewMove', { jobId, move });
      const created: FileMove[] = [];
      try {
        for (const file of files(move)) {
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
        for (const file of files(move)) await cleanMove(file, true);
        await clear(jobId, 'COMMITTED');
      } catch {
        // The verified new file is current. Retain the intent to retry cleanup on next start.
      }
      return updated;
    } finally {
      busy.delete(jobId);
    }
  }

  return {
    accounts,
    recover,
    review,
    saveAccounts: (raw: unknown) => ledger.call('video.savePublishAccounts', PublishAccounts.parse(raw)),
    record: (raw: unknown) => ledger.call('video.reviewRecord', VideoJobId.parse(raw)),
  };
}
