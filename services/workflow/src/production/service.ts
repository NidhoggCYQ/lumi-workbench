import { createHash, randomUUID } from 'node:crypto';
import {
  createReadStream,
  createWriteStream,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  copyFileSync,
  unlinkSync,
  statSync,
  constants,
} from 'node:fs';
import { pipeline } from 'node:stream/promises';
import { Readable, Transform } from 'node:stream';
import path from 'node:path';
import { z } from 'zod';
import type { Ledger } from '../db/client.js';
import { nextVideoName, videoStoryTitle } from './naming.js';
import { VideoJobId, VideoQcResult } from '../../../../packages/contracts/src/video-qc.js';
import { VideoCover, VideoTitle } from '../../../../packages/contracts/src/video-publishing.js';
import { VIDEO_CONCURRENCY } from '../../../../packages/contracts/src/video-settings.js';
import {
  VIDEO_MODELS,
  VIDEO_PRICE_TABLE_VERSION,
  VIDEO_PRICE_TABLE_CHECKED_AT,
  DEFAULT_VIDEO_PRICES,
  priceVideo,
  videoModel,
  formatFen,
  type Resolution,
  type VideoChannelId,
} from '../../../../packages/providers/src/video/catalog.js';
import {
  adapterFor,
  DEFAULT_ARK_BASE,
  wanBaseUrl,
  VideoSubmitRejected,
  type ChannelEndpoint,
  type ReferenceImage,
  type VideoAdapter,
} from '../../../../packages/providers/src/video/adapters.js';

const LoopbackOrHttps = z
  .string()
  .max(300)
  .url()
  .refine((value) => {
    const url = new URL(value);
    return url.protocol === 'https:' || (url.protocol === 'http:' && ['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname));
  }, 'VIDEO_ENDPOINT_MUST_BE_HTTPS');

const PriceTable = z.record(z.string(), z.partialRecord(z.enum(['480p', '720p', '1080p']), z.number().min(0).max(1000).nullable()));
const ConcurrencyLimit = z.number().int().min(VIDEO_CONCURRENCY.min).max(VIDEO_CONCURRENCY.max).optional();

export const VideoSettings = z.strictObject({
  seedance: z
    .strictObject({ baseUrl: LoopbackOrHttps.optional(), upstream: z.record(z.string(), z.string().min(1).max(120)).optional() })
    .optional(),
  wan: z
    .strictObject({
      workspaceId: z
        .string()
        .regex(/^[A-Za-z0-9-]{1,64}$/)
        .optional(),
      region: z.enum(['cn-beijing']).optional(),
      baseUrl: LoopbackOrHttps.optional(),
      upstream: z.record(z.string(), z.string().min(1).max(120)).optional(),
    })
    .optional(),
  prices: PriceTable.optional(),
  concurrency: z.strictObject({ seedance: ConcurrencyLimit, wan: ConcurrencyLimit }).optional(),
  videoRoot: z.string().min(3).max(260).optional(),
  /** How often accepted tasks are queried (default 15 s, as the Wan docs recommend). */
  pollIntervalMs: z.number().int().min(0).max(600000).optional(),
  /** Optional daily spending cap in fen for confirmations (off when absent). */
  dailyLimitFen: z.number().int().min(0).max(100_000_000).optional(),
});
export type VideoSettings = z.infer<typeof VideoSettings>;

import { FANYING_PROJECT_ID, roleAssets } from '../../../../packages/contracts/src/project-library.js';
import { materialLibrary } from '../materials.js';
import { customReferences, CUSTOM_REFERENCE_ID } from './custom-references.js';

type FrozenReference = { id: string; sha256: string };

export const QuoteArgs = z.strictObject({
  modelId: z.string().min(1).max(60),
  resolution: z.enum(['480p', '720p', '1080p']),
  items: z
    .array(
      z.strictObject({
        title: z.string().min(1).max(40),
        replaces: z.strictObject({ quoteId: z.string().min(1).max(40), itemNo: z.number().int().min(1).max(20) }).optional(),
        newVideo: z.boolean().optional(),
        storyId: z.string().min(1).max(60),
        prompt: z.string().min(1).max(12000),
        durationSeconds: z.number().int().min(1).max(60),
        aspectRatio: z.enum(['9:16', '16:9', '1:1']),
        roles: z.array(z.union([z.enum(roleAssets.map((role) => role.id)), z.string().regex(CUSTOM_REFERENCE_ID)])).max(8),
      }),
    )
    .min(1)
    .max(20),
});
export const ConfirmArgs = z.strictObject({
  quoteId: z.string().min(1).max(40),
  itemNumbers: z.array(z.number().int().min(1).max(20)).min(1).max(20).optional(),
});
export const StatusArgs = z.strictObject({ quoteId: z.string().min(1).max(40).optional() });
export const ExternalConfirmArgs = ConfirmArgs.extend({ userConfirmation: z.string().min(1).max(2000) });
const AttachTaskArgs = z.strictObject({
  jobId: z.uuid(),
  taskId: z
    .string()
    .trim()
    .regex(/^[A-Za-z0-9_-]{1,128}$/),
});
const MarkNotCreatedArgs = z.strictObject({ jobId: z.uuid(), note: z.string().trim().min(1).max(500) });

const CHANNEL_FOLDER: Record<VideoChannelId, string> = { seedance: 'Seedance', wan: 'Wan3.0' };
const POSITIVE = /确认|可以|开始(整批)?生成|生成吧|同意|批准|没问题|就这样|开始吧|\bok\b|好的/i;
const NEGATIVE = /不要|先不|别生成|暂不|暂停|不用|取消|等等|等一下|不确认|再改|先改|不行/;

type Scope = { projectId: string; id: string; assistantId: string; sessionId: string; canvasNodeId?: string };
type ChatSnapshot = { messages: { id: string; role: string; text: string }[] };

export type ProductionDeps = {
  ledger: Ledger;
  source: string;
  home: string;
  desktopDir: string | null;
  referenceInbox?: string;
  storyTitle: (storyId: string, projectId: string) => string;
  videoKey: (channel: VideoChannelId) => string | undefined;
  adapter?: (channel: VideoChannelId) => VideoAdapter;
  fetchImpl?: typeof fetch;
  now?: () => number;
};

/** Sanitizes a folder or file segment per the storage rules (Windows-reserved names and characters). */
export function safeSegment(value: string, fallback: string): string {
  let text = value
    .replace(/[<>:"/\\|?*\u0000-\u001f]/g, '')
    .replace(/[. ]+$/g, '')
    .trim()
    .slice(0, 40);
  if (!text || /^(CON|PRN|AUX|NUL|COM[1-9]|LPT[1-9])$/i.test(text) || text === '原片' || text === '废片') text = fallback;
  return text;
}

export function productionService(deps: ProductionDeps) {
  const now = deps.now ?? Date.now;
  const adapter = deps.adapter ?? ((channel: VideoChannelId) => adapterFor(channel, deps.fetchImpl));
  let ticking = false;

  async function settings(): Promise<VideoSettings> {
    return VideoSettings.parse(await deps.ledger.call('video.getSettings'));
  }
  function prices(s: VideoSettings) {
    const table: Record<string, Partial<Record<Resolution, number | null>>> = {};
    for (const model of VIDEO_MODELS) table[model.id] = { ...DEFAULT_VIDEO_PRICES[model.id], ...(s.prices?.[model.id] ?? {}) };
    // Previous settings saved the then-unpriced Wan cells as null. Use the published
    // defaults for those cells while keeping any explicit numeric overrides.
    const wan = table['wan-3.0']!;
    const defaults = DEFAULT_VIDEO_PRICES['wan-3.0']!;
    for (const resolution of ['720p', '1080p'] as const) {
      const published = defaults[resolution];
      if (published != null) wan[resolution] ??= published;
    }
    return table;
  }
  function upstreamOf(s: VideoSettings, modelId: string) {
    const model = videoModel(modelId);
    return (model.channel === 'seedance' ? s.seedance?.upstream : s.wan?.upstream)?.[modelId] ?? model.upstreamModel;
  }
  /** Endpoint + key, or a reason the channel cannot submit yet. */
  function endpointOf(s: VideoSettings, channel: VideoChannelId): { endpoint?: ChannelEndpoint; missing?: string } {
    const apiKey = deps.videoKey(channel);
    if (!apiKey) return { missing: channel === 'seedance' ? '未填写火山方舟 Key' : '未填写阿里云百炼 Key' };
    if (channel === 'seedance') return { endpoint: { baseUrl: s.seedance?.baseUrl ?? DEFAULT_ARK_BASE, apiKey } };
    if (s.wan?.baseUrl) return { endpoint: { baseUrl: s.wan.baseUrl, apiKey } };
    if (!s.wan?.workspaceId) return { missing: '未填写百炼业务空间 ID（Workspace ID）' };
    return { endpoint: { baseUrl: wanBaseUrl(s.wan.workspaceId, s.wan.region), apiKey } };
  }
  const library = materialLibrary(deps.source);
  const custom = customReferences(deps.home, deps.referenceInbox ?? path.join(deps.home, '自定义参考图'));
  const reference = (id: string, projectId: string) =>
    CUSTOM_REFERENCE_ID.test(id) ? custom.get(projectId, id) : library.reference(id, projectId);
  function referenceImages(projectId: string, roles: (string | FrozenReference)[]): ReferenceImage[] {
    return roles.map((role) => {
      const ref = reference(typeof role === 'string' ? role : role.id, projectId);
      if (typeof role !== 'string' && role.sha256 !== ref.sha256) throw new Error('VIDEO_REFERENCE_CHANGED');
      return { mime: ref.mime, base64: ref.bytes.toString('base64') };
    });
  }
  function videoRoot(s: VideoSettings, projectId: string): string {
    const fan = projectId === FANYING_PROJECT_ID;
    if (s.videoRoot) return fan ? path.join(s.videoRoot, '凡应') : s.videoRoot;
    if (!deps.desktopDir) throw new Error('VIDEO_ROOT_NOT_CONFIGURED');
    return path.join(deps.desktopDir, fan ? '凡应-视频' : '噜咪-视频');
  }

  async function models() {
    const s = await settings();
    const table = prices(s);
    return VIDEO_MODELS.map((model) => ({
      modelId: model.id,
      label: model.label,
      channel: model.channel,
      resolutions: model.resolutions,
      durationSeconds: [model.minSeconds, model.maxSeconds],
      prices: table[model.id],
      priceUnit: model.channel === 'seedance' ? '元/百万 token（按官方公式估算 token）' : '元/秒',
      ready: !endpointOf(s, model.channel).missing,
      notReadyReason: endpointOf(s, model.channel).missing ?? null,
      upstreamModel: upstreamOf(s, model.id),
      upstreamUnverified: model.upstreamUnverified === true,
    }));
  }

  async function quote(scope: Scope, raw: unknown) {
    const args = QuoteArgs.parse(raw);
    const s = await settings();
    const model = videoModel(args.modelId);
    const table = prices(s);
    for (const item of args.items) {
      if (item.roles.length > model.maxReferenceImages) throw new Error('VIDEO_TOO_MANY_REFERENCES');
      if (item.replaces && item.newVideo) throw new Error('VIDEO_QUOTE_REPLACEMENT_CONFLICT');
    }
    const items = args.items.map((item, index) => {
      const price = priceVideo({ modelId: model.id, resolution: args.resolution, durationSeconds: item.durationSeconds }, table);
      return {
        no: index + 1,
        replaces: item.replaces,
        newVideo: item.newVideo,
        title: videoStoryTitle(safeSegment(item.title, '未命名')),
        category: safeSegment(deps.storyTitle(item.storyId, scope.projectId), '其他'),
        storyId: item.storyId,
        prompt: item.prompt,
        durationSeconds: item.durationSeconds,
        ratio: item.aspectRatio,
        refs: [...new Set(item.roles)].map((id) => ({ id, sha256: reference(id, scope.projectId).sha256 })),
        amountFen: price.amountFen,
        basis: price.basis,
      };
    });
    const totalFen = items.reduce((sum, item) => sum + item.amountFen, 0);
    const created = await deps.ledger.call<{ id: string }>('video.createQuote', {
      projectId: scope.projectId,
      chatId: scope.id,
      assistantId: scope.assistantId,
      canvasNodeId: scope.canvasNodeId,
      modelId: model.id,
      channel: model.channel,
      resolution: args.resolution,
      items,
      totalFen,
      priceVersion: VIDEO_PRICE_TABLE_VERSION,
      now: now(),
    });
    const missing = endpointOf(s, model.channel).missing;
    return {
      quoteId: created.id,
      model: model.label,
      resolution: args.resolution,
      items: items.map((item) => ({
        no: item.no,
        title: item.title,
        durationSeconds: item.durationSeconds,
        amount: formatFen(item.amountFen),
        basis: item.basis,
      })),
      total: formatFen(totalFen),
      priceTable: '按 ' + VIDEO_PRICE_TABLE_CHECKED_AT + ' 官方价目表计算，生成后按平台实际用量对账',
      readyToGenerate: !missing,
      notReadyReason: missing ?? null,
      howToConfirm:
        '把报价发给用户，等用户在对话里回复确认（可以只确认其中几条）。用户回复确认后，再调用 lumi_quote_confirm。不要替用户确认。',
    };
  }

  /** The user message that started the current turn — the only acceptable source of a confirmation. */
  function currentUserMessage(scope: Scope, chat: ChatSnapshot) {
    const index = chat.messages.findIndex((message) => message.id === scope.assistantId);
    const user = index > 0 ? chat.messages[index - 1] : undefined;
    if (!user || user.role !== 'user') throw new Error('VIDEO_CONFIRM_USER_MESSAGE_MISSING');
    return user;
  }

  /** Built-in chat: the confirmation is the user's own message of this turn, read from the ledger. */
  async function confirm(scope: Scope, chat: ChatSnapshot, raw: unknown) {
    const args = ConfirmArgs.parse(raw);
    return confirmFrom(scope, args, currentUserMessage(scope, chat), 'built-in-chat');
  }

  /**
   * External AI (MCP): the user replied in that AI's own chat, which this app cannot see. The AI must
   * pass the user's exact words; the same checks apply and the source is recorded. (User decision
   * 2026-11-30: confirm by replying in the conversation for both built-in and external AI.)
   */
  async function confirmExternal(scope: Scope, raw: unknown, client: string) {
    const args = ExternalConfirmArgs.parse(raw);
    const { userConfirmation, ...rest } = args;
    return confirmFrom(scope, rest, { id: 'external-' + randomUUID(), text: userConfirmation }, 'mcp:' + client);
  }

  async function confirmFrom(scope: Scope, args: z.infer<typeof ConfirmArgs>, user: { id: string; text: string }, source: string) {
    if (NEGATIVE.test(user.text) || !POSITIVE.test(user.text)) throw new Error('VIDEO_CONFIRM_NOT_EXPLICIT');
    const q = await deps.ledger.call('video.getQuote', { quoteId: args.quoteId });
    const mentionedQuotes = user.text.match(/\bQ-[0-9a-f]{8}\b/gi);
    if (mentionedQuotes && !mentionedQuotes.some((id) => id.toUpperCase() === q.id)) throw new Error('VIDEO_CONFIRM_QUOTE_MISMATCH');
    if (q.chatId !== scope.id || q.projectId !== scope.projectId) throw new Error('VIDEO_QUOTE_NOT_IN_CHAT');
    const numbers: number[] = args.itemNumbers ?? q.pendingItemNumbers;
    if (!numbers.length || q.closedItems.some((item: { itemNo: number }) => numbers.includes(item.itemNo))) {
      throw new Error('VIDEO_QUOTE_DRAFT_CLOSED');
    }
    const selected = q.items.filter((item: { no: number }) => numbers.includes(item.no));
    const expectedAmountFen = selected.reduce((sum: number, item: { amountFen: number }) => sum + item.amountFen, 0);
    // If the user wrote an amount, it must be the amount of what is being confirmed.
    const amounts = [...user.text.matchAll(/(?:¥|￥)\s*(\d+(?:\.\d{1,2})?)|(\d+(?:\.\d{1,2})?)\s*元/g)].map((m) =>
      Math.round(Number(m[1] ?? m[2]) * 100),
    );
    if (amounts.length && !amounts.includes(expectedAmountFen)) throw new Error('VIDEO_CONFIRM_AMOUNT_MISMATCH');
    const s = await settings();
    const { missing } = endpointOf(s, q.channel);
    if (missing) throw new Error('VIDEO_CHANNEL_NOT_READY');
    const result = await deps.ledger.call('video.confirm', {
      quoteId: q.id,
      projectId: scope.projectId,
      chatId: scope.id,
      itemNumbers: numbers,
      expectedAmountFen,
      userMessageId: user.id,
      userText: user.text.slice(0, 2000),
      source,
      upstreamModel: upstreamOf(s, q.modelId),
      now: now(),
    });
    void tick();
    return {
      confirmed: true,
      quoteId: q.id,
      items: result.jobs.map((job: { itemNo: number; title: string; amountFen: number }) => ({
        no: job.itemNo,
        title: job.title,
        amount: formatFen(job.amountFen),
      })),
      amount: formatFen(result.amountFen),
      next: '已开始提交生成。成片会自动下载并存到视频目录，可以用 lumi_video_status 查看进度。',
    };
  }

  async function status(scope: Scope, raw: unknown) {
    const args = StatusArgs.parse(raw);
    const quotes = await deps.ledger.call<any[]>('video.listQuotes', { chatId: scope.id });
    return quotes
      .filter((q) => !args.quoteId || q.id === args.quoteId)
      .map((q) => ({
        quoteId: q.id,
        status: q.status,
        pendingItems: q.items
          .filter((item: { no: number }) => q.pendingItemNumbers.includes(item.no))
          .map((item: { no: number; title: string }) => ({ no: item.no, title: item.title })),
        jobs: q.jobs.map((job: any) => ({
          id: job.id,
          no: job.itemNo,
          title: job.title,
          state: job.state,
          file: job.filePath,
          error: job.errorCode,
        })),
      }));
  }

  // ---------------- dispatcher: submit, follow, save ----------------

  async function submit(job: any, s: VideoSettings) {
    const { endpoint } = endpointOf(s, job.channel);
    if (!endpoint) return; // Key removed after approval: stays APPROVED until the channel is ready.
    try {
      await deps.ledger.call('video.markSending', { jobId: job.id });
    } catch (error) {
      if (error instanceof Error && error.message === 'VIDEO_UPDATE_IN_PROGRESS') return;
      throw error;
    }
    let references: ReferenceImage[];
    try {
      references = referenceImages(job.projectId, JSON.parse(job.refsJson));
    } catch {
      await deps.ledger.call('video.markRejected', { jobId: job.id, code: 'VIDEO_REFERENCE_CHANGED', message: '参考图未通过核对' });
      return;
    }
    try {
      const { taskId } = await adapter(job.channel).create(endpoint, {
        upstreamModel: job.upstreamModel,
        prompt: job.prompt,
        resolution: job.resolution,
        ratio: job.ratio,
        durationSeconds: job.durationSeconds,
        referenceImages: references,
      });
      await deps.ledger.call('video.markAccepted', { jobId: job.id, taskId, nextPollAt: now() + (s.pollIntervalMs ?? 15000) });
    } catch (error) {
      if (error instanceof VideoSubmitRejected) {
        await deps.ledger.call('video.markRejected', {
          jobId: job.id,
          code: error.platformCode || error.message,
          message: error.platformMessage,
        });
      } else {
        await deps.ledger.call('video.markUnknown', {
          jobId: job.id,
          code: error instanceof Error ? error.message : 'VIDEO_SUBMIT_UNKNOWN',
        });
      }
    }
  }

  async function attachTask(input: unknown) {
    const args = AttachTaskArgs.parse(input);
    const job = await deps.ledger.call('video.checkAttachTask', args);
    const s = await settings();
    const { endpoint } = endpointOf(s, job.channel);
    if (!endpoint) throw new Error('VIDEO_CHANNEL_NOT_READY');
    let status;
    try {
      status = await adapter(job.channel).query(endpoint, args.taskId);
    } catch {
      throw new Error('VIDEO_TASK_LOOKUP_FAILED');
    }
    if (status.state === 'unknown') {
      await deps.ledger.call('video.recordAttachMiss', args);
      throw new Error('VIDEO_PLATFORM_TASK_NOT_FOUND');
    }
    // Keep the task in UNKNOWN until the platform confirms the ID is valid.
    const attached = await deps.ledger.call('video.attachTask', { ...args, status, pollDelayMs: s.pollIntervalMs ?? 15000 });
    void tick();
    return attached;
  }

  async function markNotCreated(input: unknown) {
    const updated = await deps.ledger.call('video.markNotCreated', MarkNotCreatedArgs.parse(input));
    void tick();
    return updated;
  }

  async function follow(job: any, s: VideoSettings) {
    const { endpoint } = endpointOf(s, job.channel);
    if (!endpoint) return;
    try {
      const result = await adapter(job.channel).query(endpoint, job.taskId);
      await deps.ledger.call('video.observe', { jobId: job.id, status: result, pollDelayMs: s.pollIntervalMs ?? 15000 });
    } catch {
      // Query failures never change the job; the next tick asks again for the same task.
    }
  }

  async function save(job: any, s: VideoSettings) {
    if (!job.videoUrl) return;
    const created = new Date(job.createdAt);
    const folderName = `${created.getMonth() + 1}月${created.getDate()}日-${CHANNEL_FOLDER[job.channel as VideoChannelId]}`;
    const groupKey = `${created.getFullYear()}-${created.getMonth() + 1}-${created.getDate()}|${job.channel}|${job.category}`;
    const folder = path.join(videoRoot(s, job.projectId), folderName, job.category);
    const tempDir = path.join(deps.home, 'downloads');
    try {
      for (const dir of [folder, path.join(folder, '原片'), path.join(folder, '废片'), tempDir]) mkdirSync(dir, { recursive: true });
      const temp = path.join(tempDir, job.id + '.part');
      const digest = async (file: string) => {
        const hash = createHash('sha256');
        for await (const chunk of createReadStream(file)) hash.update(chunk);
        return hash.digest('hex');
      };
      if (
        job.plannedFilePath &&
        existsSync(job.plannedFilePath) &&
        statSync(job.plannedFilePath).size === job.bytes &&
        (await digest(job.plannedFilePath)) === job.sha256
      ) {
        await deps.ledger.call('video.markSaved', { jobId: job.id });
        try {
          unlinkSync(temp);
        } catch {
          /* A leftover download does not affect the saved output. */
        }
        return;
      }
      const response = await (deps.fetchImpl ?? fetch)(job.videoUrl, { signal: AbortSignal.timeout(10 * 60 * 1000) });
      if (!response.ok || !response.body) throw new Error('VIDEO_DOWNLOAD_HTTP_' + response.status);
      const hash = createHash('sha256');
      let bytes = 0;
      const meter = new Transform({
        transform(chunk, _encoding, done) {
          bytes += chunk.length;
          if (bytes > 2 * 1024 * 1024 * 1024) return done(new Error('VIDEO_DOWNLOAD_TOO_LARGE'));
          hash.update(chunk);
          done(null, chunk);
        },
      });
      await pipeline(Readable.fromWeb(response.body as any), meter, createWriteStream(temp));
      if (bytes === 0 || statSync(temp).size !== bytes) throw new Error('VIDEO_DOWNLOAD_INCOMPLETE');
      const sha256 = hash.digest('hex');
      let target: string = job.plannedFilePath;
      if (target && sha256 !== job.sha256) throw new Error('VIDEO_DOWNLOAD_CHANGED');
      if (!target || existsSync(target)) {
        const history = await deps.ledger.call<{ basePath: string; sequenceNo: number }[]>('video.outputNames', {
          jobId: job.id,
          groupKey,
        });
        const disk = [folder, path.join(folder, '原片'), path.join(folder, '废片')].flatMap((dir) =>
          readdirSync(dir, { withFileTypes: true })
            .filter((entry) => entry.isFile())
            .map(({ name }) => name),
        );
        const maximum = Math.max(
          0,
          ...history.map(({ sequenceNo }) => sequenceNo),
          ...disk.map((name) => Number(/^(\d+)-/.exec(name)?.[1] ?? 0)),
        );
        const name = nextVideoName(
          job.title,
          history.map(({ basePath }) => path.basename(basePath)),
          disk,
          maximum,
        );
        target = path.join(folder, `${name.sequenceNo}-${name.title}-v${name.version}.mp4`);
        await deps.ledger.call('video.reserveOutput', {
          jobId: job.id,
          filePath: target,
          sha256,
          bytes,
          groupKey,
          sequenceNo: name.sequenceNo,
        });
      }
      copyFileSync(temp, target, constants.COPYFILE_EXCL);
      if (statSync(target).size !== bytes || (await digest(target)) !== sha256) throw new Error('VIDEO_SAVE_VERIFY_FAILED');
      await deps.ledger.call('video.markSaved', { jobId: job.id });
      try {
        unlinkSync(temp);
      } catch {
        /* A leftover download does not affect the saved output. */
      }
    } catch (error) {
      await deps.ledger.call('video.markSaveError', {
        jobId: job.id,
        code: error instanceof Error ? error.message.slice(0, 120) : 'VIDEO_SAVE_FAILED',
        message: '收片未完成，会自动重试；原任务和视频链接保留，不会重新生成。',
      });
    }
  }

  /** One pass of the dispatcher. Safe to call repeatedly; never runs concurrently with itself. */
  async function tick() {
    if (ticking) return;
    ticking = true;
    try {
      const s = await settings();
      const active = await deps.ledger.call<any[]>('video.jobsByState', { states: ['SENDING', 'ACCEPTED', 'RUNNING', 'UNKNOWN'] });
      const approved = (await deps.ledger.call<boolean>('video.updateHold'))
        ? []
        : await deps.ledger.call<any[]>('video.jobsByState', { states: ['APPROVED'] });
      for (const channel of ['seedance', 'wan'] as const) {
        // UNKNOWN jobs keep their concurrency slot: they may be running on the platform.
        const limit = s.concurrency?.[channel] ?? VIDEO_CONCURRENCY.default;
        let used = active.filter((job) => job.channel === channel).length;
        for (const job of approved.filter((j) => j.channel === channel)) {
          if (used >= limit) break;
          used += 1;
          await submit(job, s);
        }
      }
      for (const job of await deps.ledger.call<any[]>('video.jobsByState', { states: ['ACCEPTED', 'RUNNING'] })) {
        if (job.nextPollAt <= now()) await follow(job, s);
      }
      for (const job of await deps.ledger.call<any[]>('video.jobsByState', { states: ['SUCCEEDED'] })) {
        if (job.nextPollAt <= now()) await save(job, s);
      }
    } finally {
      ticking = false;
    }
  }

  async function savedJob(jobId: string, scope?: Scope) {
    const job = await deps.ledger.call('video.getJob', { jobId });
    if (scope && (job.projectId !== scope.projectId || job.chatId !== scope.id)) throw new Error('VIDEO_JOB_NOT_IN_CHAT');
    if (job.state !== 'SAVED') throw new Error('VIDEO_JOB_NOT_SAVED');
    return job;
  }

  async function readQc(scope: Scope, raw: unknown) {
    const { jobId } = VideoJobId.parse(raw);
    const job = await savedJob(jobId, scope);
    return { state: job.qcState, result: job.qcJson ? VideoQcResult.parse(JSON.parse(job.qcJson)) : null };
  }

  async function setTitle(input: unknown, scope?: Scope) {
    const args = VideoTitle.parse(input);
    await savedJob(args.jobId, scope);
    return deps.ledger.call('video.setTitle', { ...args, source: scope ? 'ai' : 'user' });
  }

  async function setCover(input: unknown, scope?: Scope) {
    const args = VideoCover.parse(input);
    await savedJob(args.jobId, scope);
    return deps.ledger.call('video.requestCover', args);
  }

  return {
    models,
    customReferences: custom,
    quote,
    confirm,
    confirmExternal,
    status,
    tick,
    settings,
    attachTask,
    markNotCreated,
    readQc,
    setTitle,
    setCover,
    saveSettings: (next: unknown) => deps.ledger.call('video.saveSettings', { settings: VideoSettings.parse(next) }),
  };
}

export type ProductionService = ReturnType<typeof productionService>;
export const newJobId = () => randomUUID();
