import { simulationDelivery } from './simulation-delivery.js';
import { ConfirmProductionPlan, type ProductionPlan } from '../../../packages/contracts/src/production-plan.js';
import { simulationQuote, simulationRoute } from './simulation-quote.js';
import { MediaClient } from './media-client.js';
import { z } from 'zod';
import { WorkspaceId } from '../../../packages/contracts/src/workspace.js';
import path from 'node:path';
import { mkdirSync, readFileSync, existsSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { createHash, randomUUID } from 'node:crypto';
import { Ledger } from './db/client.js';
import { dispatch } from './dispatch.js';
import { FakeVideoServer } from '../../../tests/fakes/video-server.js';
import { LocalTransport } from '../../../packages/providers/src/local-transport.js';
import type { Review } from '../../../packages/contracts/src/command.js';
import {
  ProjectInput,
  NewChatInput,
  ChatScope,
  ChatInput,
  DraftInput,
  BatchScope,
  BindBatchInput,
  DemoDraftInput,
} from '../../../packages/contracts/src/workspace.js';
import { readBridge } from './tools/read-bridge.js';
import { materialLibrary, type MaterialOverrideRow } from './materials.js';
import { stories } from '../../../packages/contracts/src/project-library.js';
import {
  MaterialRevisionsInput,
  ResetMaterialInput,
  SaveMaterialInput,
  SaveWorkflowGraphInput,
  WorkflowProjectScope,
} from '../../../packages/contracts/src/workflow-graph.js';
import { completeChat, listModels, type RoutedRequest } from './ai/openai-compatible.js';
import { AiProviderId, AiProviderRef, AiSettings, SaveAiSettingsInput, type AiKeyStatus } from '../../../packages/contracts/src/ai.js';
import { AI_PRESETS } from '../../../packages/providers/src/ai-presets.js';
import { productionService, QuoteArgs, type ProductionService } from './production/service.js';
import { episodeService, type EpisodeService } from './production/episodes.js';
import { videoQuality } from './production/qc.js';
import { videoReview } from './production/review.js';
import { DailyDeleteDrafts, DailyEdit, DailyScope } from '../../../packages/contracts/src/daily.js';
import { analyticsService } from './analytics.js';
import { externalTools, EXTERNAL_TOOLS } from './mcp/external-tools.js';
import { VIDEO_MODELS, DEFAULT_VIDEO_PRICES, VIDEO_PRICE_TABLE_CHECKED_AT } from '../../../packages/providers/src/video/catalog.js';

let ledger: Ledger;
let fake: FakeVideoServer;
let delivery: ReturnType<typeof simulationDelivery>;
let config: { home: string; source: string; cacheRoot: string; production?: boolean };
let library: ReturnType<typeof materialLibrary>;
let harness: any;
let media: MediaClient | undefined;
let mediaStarting: Promise<MediaClient> | undefined;
async function canvas(allowRestart = false) {
  if (media && !media.available) {
    if (!allowRestart) throw new Error('MEDIA_PROCESS_UNAVAILABLE');
    mediaStarting = undefined;
  }
  if (!mediaStarting) {
    const instance = new MediaClient({
      cacheRoot: config.cacheRoot,
      home: path.join(config.home, 'media'),
    });
    media = instance;
    mediaStarting = instance.ready.then(() => instance);
    mediaStarting.catch(() => {
      mediaStarting = undefined;
    });
  }
  return mediaStarting;
}
const MediaView = z.object({ projectId: WorkspaceId, viewId: z.string().uuid() }).strict();
const CanvasVideoQuote = QuoteArgs.extend({
  projectId: WorkspaceId,
  chatId: WorkspaceId,
  canvasNodeId: z.string().regex(/^[A-Za-z0-9:_-]{1,200}$/),
});
async function mediaRequest(method: string, input: unknown) {
  const p = (
    method === 'mediaSave'
      ? MediaView.extend({ command: z.unknown() }).strict()
      : method === 'mediaPause'
        ? MediaView.extend({ chatId: WorkspaceId, revision: z.number().int().positive() }).strict()
        : method === 'mediaReceipt'
          ? MediaView.extend({ operationId: z.string().uuid() }).strict()
          : MediaView
  ).parse(input);
  const project = await ledger.call('workspace.project', { projectId: p.projectId });
  if (method === 'mediaPause') await ledger.call('workspace.getChat', { projectId: p.projectId, id: (p as any).chatId });
  const commands: Record<string, string> = {
    mediaOpen: 'open',
    mediaInspect: 'inspect',
    mediaSave: 'applyUi',
    mediaPause: 'pause',
    mediaResume: 'resume',
    mediaHeartbeat: 'heartbeat',
    mediaReceipt: 'receipt',
    mediaClose: 'close',
  };
  const runtime = await canvas(method === 'mediaOpen');
  return runtime.call(commands[method]!, method === 'mediaOpen' ? { ...p, name: project.name } : p);
}
let tools: ReturnType<typeof readBridge>;
let harnessStarting: Promise<any> | undefined;
const busy = new Set<string>();
let simulationDispatching = false;
const sessions = new Map<string, any>();

// Conversation-model API keys, decrypted by the Electron main process and pushed here with
// 'setSecrets'. Kept only in memory; never written to the ledger, logs, or the DSH process.
let aiKeys = new Map<AiProviderId, string>();
// Video platform keys (Volcengine Ark for Seedance, Alibaba Model Studio for Wan), same handling.
let videoKeys = new Map<'seedance' | 'wan', string>();
let production: ProductionService;
let episodes: EpisodeService;
let quality: ReturnType<typeof videoQuality>;
let reviewing: ReturnType<typeof videoReview>;
let analysis: ReturnType<typeof analyticsService>;
let external: ReturnType<typeof externalTools>;
let dispatcherTimer: ReturnType<typeof setInterval> | undefined;
let closing: Promise<void> | undefined;

function closeServices() {
  closing ??= (async () => {
    if (dispatcherTimer) clearInterval(dispatcherTimer);
    if (harnessStarting) await harnessStarting.catch(() => undefined);
    await Promise.allSettled([harness?.close(), media?.close(), fake?.close(), ledger?.close()]);
  })();
  return closing;
}

/** Adds this chat's video quotes (with jobs) so the UI can render quote cards under their message. */
async function withQuotes(chat: Record<string, any>): Promise<Record<string, any>> {
  return { ...chat, videoQuotes: await ledger.call<unknown[]>('video.listQuotes', { chatId: chat.id }) };
}

function maskKey(key: string): string {
  return key.length <= 8 ? '••••' : key.slice(0, 3) + '••••' + key.slice(-4);
}

function keyStatus(): AiKeyStatus[] {
  return AiProviderId.options.map((provider) => {
    const key = aiKeys.get(provider);
    return { provider, stored: Boolean(key), masked: key ? maskKey(key) : null };
  });
}

const AI_ERROR_TEXT: Record<string, string> = {
  AI_KEY_MISSING: '还没有填写这个模型的 Key，请到“设置 · 模型与 Key”填写。',
  AI_KEY_INVALID: 'Key 无效或已过期，请到“设置 · 模型与 Key”检查。',
  AI_BALANCE_INSUFFICIENT: '模型账户余额不足，请到模型厂商控制台充值。',
  AI_PERMISSION_DENIED: '这个 Key 没有调用该模型的权限。',
  AI_MODEL_OR_ENDPOINT_NOT_FOUND: '找不到该模型或接口地址，请检查设置里的模型名称和地址。',
  AI_RATE_LIMITED: '模型调用太频繁，被厂商限流了，请稍后再试。',
  AI_PROVIDER_UNAVAILABLE: '模型厂商服务暂时不可用，请稍后再试。',
  AI_TIMEOUT: '模型长时间没有返回，已停止等待。可以重新发送这条消息。',
  AI_NETWORK_UNREACHABLE: '连不上模型服务，请检查网络。',
};

/**
 * Handles one conversation-model call forwarded from DSH. With no real model selected the
 * offline demo model answers (this is also what the automated tests use).
 */
async function modelCall(input: { sessionId?: string | null; request: RoutedRequest }) {
  const settings = await ledger.call<AiSettings>('ai.getSettings');
  const provider = settings.activeProvider;
  if (!provider) return { mode: 'offline' };
  const config = settings.providers[provider];
  const apiKey = aiKeys.get(provider);
  let code: string;
  if (!config || !apiKey) {
    code = 'AI_KEY_MISSING';
  } else {
    const scope = input.sessionId ? tools.scopeOf(input.sessionId) : undefined;
    try {
      const reply = await completeChat({ baseUrl: config.baseUrl, model: config.model, apiKey }, input.request);
      await ledger.call('ai.recordUsage', {
        provider,
        model: config.model,
        projectId: scope?.projectId ?? null,
        chatId: scope?.id ?? null,
        inputTokens: reply.usage.inputTokens,
        outputTokens: reply.usage.outputTokens,
        at: Date.now(),
      });
      return { mode: 'remote', ...reply };
    } catch (error) {
      code = error instanceof Error ? error.message : 'AI_UNKNOWN_ERROR';
    }
  }
  // Shown to the user as the assistant reply; nothing was generated or charged for video.
  const text = '【模型调用失败】' + (AI_ERROR_TEXT[code] ?? '错误代码 ' + code + '。');
  return { mode: 'remote', text, toolCalls: [], finish: 'stop', usage: { inputTokens: 0, outputTokens: 0 } };
}

// Concurrent conversations share one owned SDK process. Failed startup cannot
// accidentally spawn an additional runtime alongside another in-flight startup.
async function engine() {
  if (harness) return harness;
  if (!harnessStarting) {
    harnessStarting = (async () => {
      const runtime = await import(pathToFileURL(path.join(config.source, 'integrations/agent/dsh/runtime.mjs')).href);
      harness = await runtime.createIsolatedHarness({
        dependencyRoot: path.join(config.cacheRoot, 'dsh-runtime'),
        home: path.join(config.home, 'dsh'),
        workspace: path.join(config.home, 'workspace'),
        onToolRead: (request: unknown) => tools.dispatch(request),
        onModelCall: (request: any) => modelCall(request),
      });
      return harness;
    })();
    harnessStarting.catch(() => {
      harnessStarting = undefined;
    });
  }
  return harnessStarting;
}

async function scopedBatch(input: unknown) {
  const p = BatchScope.parse(input);
  const batch = await ledger.call('getBatch', { batchId: p.batchId });
  if (batch.projectId !== p.projectId) throw new Error('BATCH_NOT_IN_PROJECT');
  return batch;
}

async function execute(method: string, input: any) {
  if (
    config?.production &&
    [
      'demoDraft',
      'renewSimulationQuote',
      'challenge',
      'approvedDemo',
      'reconcileDemo',
      'receiveSimulationResult',
      'previewSimulationResult',
      'reviewSimulationResult',
      'archiveSimulationResult',
    ].includes(method)
  ) {
    throw new Error('SIMULATION_DEVELOPMENT_ONLY');
  }
  switch (method) {
    case 'init': {
      if (ledger) throw new Error('ALREADY_INITIALIZED');
      config = input;
      mkdirSync(config.home, { recursive: true });
      ledger = new Ledger(path.join(config.cacheRoot, 'build/db-worker.cjs'), path.join(config.home, 'ledger.sqlite'), input.approvalKey);
      await ledger.ready;
      const previousM0 = path.join(config.home, 'chats.json');
      const legacy = existsSync(previousM0) ? JSON.parse(readFileSync(previousM0, 'utf8')) : [];
      await ledger.call('workspace.bootstrap', { legacy });
      if (!config.production) {
        const fixture = readFileSync(path.join(config.source, 'vendor/beatdesign/tests/fixtures/tiny-black.mp4'));
        if (createHash('sha256').update(fixture).digest('hex') !== 'e909da091f93670165236ae1c1a8c677ab687532951b2d2a285a41edeefaf99b') {
          throw new Error('SIMULATION_FIXTURE_INTEGRITY_MISMATCH');
        }
        fake = await new FakeVideoServer(
          'accepted',
          path.join(config.home, 'fake-wire.jsonl'),
          path.join(config.home, 'fake-cloud.json'),
          fixture,
        ).start();
        delivery = simulationDelivery(ledger, config.home, config.cacheRoot, new LocalTransport(fake.origin));
      }
      quality = videoQuality(ledger, config.cacheRoot, config.home);
      reviewing = videoReview(ledger);
      analysis = analyticsService(ledger, typeof input.desktopDir === 'string' ? input.desktopDir : null);
      await reviewing.recover();
      library = materialLibrary(config.source);
      const savedOverrides = await ledger.call<MaterialOverrideRow[]>('custom.listMaterialOverrides', {});
      library.hydrateOverrides(savedOverrides);
      production = productionService({
        ledger,
        source: config.source,
        home: config.home,
        desktopDir: typeof input.desktopDir === 'string' ? input.desktopDir : null,
        storyTitle: (storyId, projectId) => {
          const matched = stories.find((story) => story.id === storyId);
          if (matched) return matched.title;
          try {
            return library.get(storyId, projectId).title;
          } catch {
            return '其他';
          }
        },
        referenceInbox: typeof input.referenceInbox === 'string' ? input.referenceInbox : undefined,
        videoKey: (channel) => videoKeys.get(channel),
      });
      // Submits approved jobs, follows accepted tasks and saves finished videos. Restart-safe:
      // UNKNOWN jobs are never resent; accepted jobs are only queried.
      dispatcherTimer = setInterval(() => void production.tick().catch(() => undefined), 3000);
      episodes = episodeService({
        ledger,
        source: config.source,
        home: config.home,
        desktopDir: typeof input.desktopDir === 'string' ? input.desktopDir : null,
        production,
      });
      external = externalTools({ ledger, library, production: () => production, analysis: () => analysis, episodes: () => episodes });
      tools = readBridge(
        ledger,
        library,
        {
          lookup: async (projectId) => (mediaStarting ? (await mediaStarting).call('lookup', { projectId }) : null),
          apply: async (scope, command) => {
            if (!mediaStarting) throw new Error('CANVAS_PAUSE_REQUIRED');
            return (await mediaStarting).call('agentApply', {
              projectId: scope.projectId,
              chatId: scope.id,
              sessionId: scope.sessionId,
              command,
            });
          },
        },
        () => production,
      );
      return { ready: true };
    }
    case 'overview': {
      const workspace = await ledger.call('workspace.summary');
      return {
        ...workspace,
        simulationResults: await ledger.call('simulationResult.list'),
        batches: await ledger.call('list', { limit: 1000 }),
        counters: await ledger.call('counters'),
        fakeStats: fake?.stats ?? { wirePosts: 0 },
        service: {
          connectedAt: Date.now(),
          dsh: harness ? 'READY' : 'ON_DEMAND',
          activeChats: busy.size,
          ...(await ledger.call('eventHead')),
        },
        production: config.production === true,
      };
    }
    case 'mediaOpen':
    case 'mediaInspect':
    case 'mediaSave':
    case 'mediaPause':
    case 'mediaResume':
    case 'mediaHeartbeat':
    case 'mediaReceipt':
    case 'mediaClose':
      return mediaRequest(method, input);
    case 'createProject':
      return ledger.call('workspace.createProject', ProjectInput.parse(input));
    case 'newChat':
      return ledger.call('workspace.newChat', NewChatInput.parse(input));
    case 'getChat':
      return withQuotes(await ledger.call('workspace.getChat', ChatScope.parse(input)));
    case 'deleteChat':
      return ledger.call('workspace.deleteChat', ChatScope.parse(input));
    case 'saveDraft':
      return ledger.call('workspace.saveDraft', DraftInput.parse(input));
    case 'bindBatch':
      return ledger.call('workspace.bindBatch', BindBatchInput.parse(input));
    case 'setSecrets': {
      // Sent only by the Electron main process (not reachable from the renderer allow-list).
      const next = new Map<AiProviderId, string>();
      for (const [provider, key] of Object.entries((input?.aiKeys ?? {}) as Record<string, unknown>)) {
        if (typeof key === 'string' && key) next.set(AiProviderId.parse(provider), key);
      }
      aiKeys = next;
      const nextVideo = new Map<'seedance' | 'wan', string>();
      for (const [channel, key] of Object.entries((input?.videoKeys ?? {}) as Record<string, unknown>)) {
        if ((channel === 'seedance' || channel === 'wan') && typeof key === 'string' && key) nextVideo.set(channel, key);
      }
      videoKeys = nextVideo;
      return { providers: [...next.keys()], video: [...nextVideo.keys()] };
    }
    case 'videoSettings': {
      const settings = await production.settings();
      return {
        settings,
        models: await production.models(),
        defaultPrices: DEFAULT_VIDEO_PRICES,
        priceCheckedAt: VIDEO_PRICE_TABLE_CHECKED_AT,
        catalog: VIDEO_MODELS,
        keys: (['seedance', 'wan'] as const).map((channel) => {
          const key = videoKeys.get(channel);
          return { channel, stored: Boolean(key), masked: key ? maskKey(key) : null };
        }),
      };
    }
    case 'saveVideoSettings':
      return production.saveSettings(input);
    case 'videoJobs':
      return ledger.call('video.listJobs', { projectId: typeof input?.projectId === 'string' ? input.projectId : null });
    case 'videoBilling':
      return ledger.call('video.billingSummary', {
        projectId: typeof input?.projectId === 'string' ? input.projectId : null,
        sinceDay: typeof input?.sinceDay === 'string' ? input.sinceDay : null,
        todayDay: typeof input?.todayDay === 'string' ? input.todayDay : null,
      });
    case 'videoActiveCount':
      return ledger.call('video.activeCount');
    case 'softwareUpdateHold':
      return ledger.call('video.updateHold', { enabled: z.boolean().parse(input.enabled) });
    case 'softwareUpdateActive':
      return ledger.call('video.updateActive');
    case 'softwareUpdateBackup': {
      const backupDir = path.join(config.home, 'backups');
      mkdirSync(backupDir, { recursive: true });
      const backup = path.join(backupDir, 'ledger-' + Date.now() + '-' + randomUUID() + '.sqlite');
      return ledger.call('video.updateBackup', { file: backup });
    }
    case 'videoImportReference': {
      const { projectId, chatId, name, base64 } = z
        .strictObject({ projectId: WorkspaceId, chatId: WorkspaceId, name: z.string(), base64: z.string() })
        .parse(input);
      await ledger.call('workspace.getChat', { projectId, id: chatId });
      return production.customReferences.importUpload(projectId, name, base64);
    }
    case 'videoCanvasQuote': {
      const { projectId, chatId, canvasNodeId, ...args } = CanvasVideoQuote.parse(input);
      const chat = await ledger.call('workspace.getChat', { projectId, id: chatId });
      return production.quote(
        { projectId, id: chatId, assistantId: 'canvas-' + randomUUID(), sessionId: chat.sessionId, canvasNodeId },
        args,
      );
    }
    case 'videoCanvasResults': {
      const projectId = WorkspaceId.parse(input?.projectId);
      await ledger.call('workspace.project', { projectId });
      return ledger.call('video.canvasResults', { projectId });
    }
    case 'episodesList':
      return episodes.listEpisodes(WorkspaceId.parse(input?.projectId));
    case 'episodeGet':
      return episodes.getEpisode(WorkspaceId.parse(input?.projectId), String(input?.episodeId ?? ''));
    case 'episodeUpsert':
      return episodes.upsertEpisode(input);
    case 'episodeDelete':
      return episodes.deleteEpisode(WorkspaceId.parse(input?.projectId), String(input?.episodeId ?? ''));
    case 'episodeAssetsList':
      return episodes.listAssets(WorkspaceId.parse(input?.projectId));
    case 'episodeAssetSave':
      return episodes.saveAssetMeta(input);
    case 'episodeAssetImport':
      return episodes.importAssetImage(input);
    case 'episodeAssetDelete':
      return episodes.deleteCustomAsset(WorkspaceId.parse(input?.projectId), String(input?.assetId ?? ''));
    case 'episodeVoicesList':
      return episodes.listVoices(WorkspaceId.parse(input?.projectId));
    case 'episodeVoiceImport':
      return episodes.importVoice(input);
    case 'episodeVoiceSetDefault':
      return episodes.setDefaultVoice(WorkspaceId.parse(input?.projectId), input?.voiceId ? String(input.voiceId) : null);
    case 'episodeVoiceDelete':
      return episodes.deleteVoice(WorkspaceId.parse(input?.projectId), String(input?.voiceId ?? ''));
    case 'episodeVoiceData':
      return episodes.readVoiceDataUrl(WorkspaceId.parse(input?.projectId), String(input?.voiceId ?? ''));
    case 'episodeQuoteBatch':
      return episodes.quoteEpisodes(input);
    case 'episodeConfirmQuote':
      return episodes.confirmEpisodeQuote(input);
    case 'episodeCompose':
      return episodes.composeEpisode(input);
    case 'episodeCompile':
      return episodes.compileEpisodes(input);
    case 'mcpTools':
      return EXTERNAL_TOOLS;
    case 'mcpCall':
      return external(input);
    case 'videoJob':
      return ledger.call('video.getJob', { jobId: String(input?.jobId ?? '') });
    case 'videoAttachTask':
      return production.attachTask(input);
    case 'videoMarkNotCreated':
      return production.markNotCreated(input);
    case 'videoQcNext':
      return quality.next();
    case 'videoQcFinish':
      return quality.finish(input);
    case 'videoSetTitle':
      return production.setTitle(input);
    case 'videoSetCover':
      return production.setCover(input);
    case 'videoCoverNext':
      return ledger.call('video.coverPending');
    case 'videoCoverFinish':
      return quality.finishCover(input);
    case 'videoReview':
      return reviewing.review(input);
    case 'dailyRows':
      return ledger.call('video.dailyRows', DailyScope.parse(input));
    case 'dailyEdit':
      return ledger.call('video.dailyEdit', DailyEdit.parse(input));
    case 'dailyDeleteDrafts':
      return ledger.call('video.dailyDeleteDrafts', { ...DailyDeleteDrafts.parse(input), now: Date.now() });
    case 'dailySync':
      return reviewing.organize(input);
    case 'analysisOpen':
    case 'analysisSheet':
    case 'analysisPreview':
    case 'analysisSave':
    case 'analysisList':
    case 'analysisLoad':
    case 'analysisHighlights':
    case 'analysisReview':
    case 'analysisOpenLink':
    case 'analysisExport':
    case 'analysisTemplate':
    case 'analysisStrategy':
    case 'analysisSaveStrategy':
    case 'analysisSetCategory':
    case 'analysisPlan':
    case 'analysisExportOrganized':
      return analysis(method, input);
    case 'videoReviewRecord':
      return reviewing.record(input);
    case 'videoPublishAccounts':
      return reviewing.accounts();
    case 'videoSaveAccounts':
      return reviewing.saveAccounts(input);
    case 'videoTick':
      await production.tick();
      return { ok: true };
    case 'aiSettings':
      return { settings: await ledger.call('ai.getSettings'), presets: AI_PRESETS, keys: keyStatus() };
    case 'saveAiSettings': {
      const next = SaveAiSettingsInput.parse(input);
      const previous = await ledger.call<AiSettings>('ai.getSettings');
      // A key is bound to the endpoint it was entered for: changing the address drops the key.
      const keysCleared = AiProviderId.options.filter((provider) => {
        const before = previous.providers[provider]?.baseUrl;
        const after = next.providers[provider]?.baseUrl;
        return aiKeys.has(provider) && before !== undefined && before !== after;
      });
      for (const provider of keysCleared) aiKeys.delete(provider);
      const settings = await ledger.call('ai.saveSettings', { settings: next });
      return { settings, keysCleared, keys: keyStatus() };
    }
    case 'aiTest': {
      const { provider } = AiProviderRef.parse(input);
      const settings = await ledger.call<AiSettings>('ai.getSettings');
      const config = settings.providers[provider];
      const apiKey = aiKeys.get(provider);
      if (!config) return { ok: false, code: 'AI_PROVIDER_NOT_CONFIGURED' };
      if (!apiKey) return { ok: false, code: 'AI_KEY_MISSING', message: AI_ERROR_TEXT.AI_KEY_MISSING };
      try {
        const models = await listModels({ baseUrl: config.baseUrl, apiKey });
        return { ok: true, models, modelListed: models.includes(config.model) };
      } catch (error) {
        const code = error instanceof Error ? error.message : 'AI_UNKNOWN_ERROR';
        return { ok: false, code, message: AI_ERROR_TEXT[code] ?? code };
      }
    }
    case 'aiUsage':
      return ledger.call('ai.usageSummary', { since: Number.isSafeInteger(input?.since) ? input.since : 0 });
    case 'materials':
    case 'material': {
      const projectId = input?.projectId === undefined ? undefined : WorkspaceId.parse(input.projectId);
      if (projectId) await ledger.call('workspace.project', { projectId });
      return method === 'materials' ? library.list(projectId) : library.get(input.id, projectId);
    }
    case 'saveMaterial': {
      const p = SaveMaterialInput.parse(input);
      await ledger.call('workspace.project', { projectId: p.projectId });
      const normalized = p.text.replace(/\r\n/g, '\n');
      const previous = library.get(p.id, p.projectId);
      if (!previous.editable) throw new Error('MATERIAL_NOT_EDITABLE');
      const saved = await ledger.call<{ updatedAt: number }>('custom.saveMaterialOverride', {
        projectId: p.projectId,
        materialId: p.id,
        text: normalized,
        previousText: previous.text ?? '',
        note: p.note,
        now: Date.now(),
      });
      library.setOverride(p.projectId, p.id, normalized, saved.updatedAt);
      return {
        material: library.get(p.id, p.projectId),
        revisions: await ledger.call('custom.listMaterialRevisions', { projectId: p.projectId, materialId: p.id }),
      };
    }
    case 'resetMaterial': {
      const p = ResetMaterialInput.parse(input);
      await ledger.call('workspace.project', { projectId: p.projectId });
      const current = library.get(p.id, p.projectId);
      if (!current.editable) throw new Error('MATERIAL_NOT_EDITABLE');
      if (p.revisionId !== undefined) {
        const restored = await ledger.call<{ text: string; updatedAt: number }>('custom.restoreMaterialRevision', {
          projectId: p.projectId,
          materialId: p.id,
          revisionId: p.revisionId,
          now: Date.now(),
        });
        library.setOverride(p.projectId, p.id, restored.text, restored.updatedAt);
      } else {
        await ledger.call('custom.resetMaterialOverride', {
          projectId: p.projectId,
          materialId: p.id,
          now: Date.now(),
        });
        library.setOverride(p.projectId, p.id, null);
      }
      return {
        material: library.get(p.id, p.projectId),
        revisions: await ledger.call('custom.listMaterialRevisions', { projectId: p.projectId, materialId: p.id }),
      };
    }
    case 'materialRevisions': {
      const p = MaterialRevisionsInput.parse(input);
      await ledger.call('workspace.project', { projectId: p.projectId });
      library.get(p.id, p.projectId);
      return ledger.call('custom.listMaterialRevisions', { projectId: p.projectId, materialId: p.id });
    }
    case 'workflowGraph': {
      const p = WorkflowProjectScope.parse(input);
      await ledger.call('workspace.project', { projectId: p.projectId });
      return ledger.call('custom.getWorkflow', { projectId: p.projectId });
    }
    case 'saveWorkflowGraph': {
      const p = SaveWorkflowGraphInput.parse(input);
      await ledger.call('workspace.project', { projectId: p.projectId });
      return ledger.call('custom.saveWorkflow', { projectId: p.projectId, graph: p.graph, now: Date.now() });
    }
    case 'resetWorkflowGraph': {
      const p = WorkflowProjectScope.parse(input);
      await ledger.call('workspace.project', { projectId: p.projectId });
      return ledger.call('custom.resetWorkflow', { projectId: p.projectId });
    }
    case 'chat': {
      const p = ChatInput.parse(input);
      if (busy.has(p.id)) throw new Error('CHAT_BUSY');
      busy.add(p.id);
      let turn: Record<string, any> | undefined;
      try {
        const started = await ledger.call('workspace.startTurn', p);
        turn = started;
        const h = await engine();
        let session = sessions.get(p.id);
        if (!session) {
          session = started.previousCount === 0 ? h.session(started.sessionId) : await h.resumeSession(started.sessionId);
          sessions.set(p.id, session);
        }
        const releaseTools = tools.bind({
          projectId: p.projectId,
          id: p.id,
          sessionId: started.sessionId,
          assistantId: started.assistantId,
        });
        let result;
        try {
          result = await session.run(p.text);
        } finally {
          await releaseTools();
        }
        return withQuotes(
          await ledger.call('workspace.finishTurn', {
            projectId: p.projectId,
            id: p.id,
            assistantId: started.assistantId,
            text: result.finalResponse || '本次回复已结束，未返回文本。',
          }),
        );
      } catch (error) {
        if (turn)
          await ledger.call('workspace.finishTurn', {
            projectId: p.projectId,
            id: p.id,
            assistantId: turn.assistantId,
            text: '本次回复未完成：' + (error instanceof Error ? error.message : 'UNKNOWN_ERROR') + '。原会话已保留，没有自动重发。',
          });
        throw error;
      } finally {
        busy.delete(p.id);
      }
    }
    case 'confirmProductionPlan': {
      const confirmation = ConfirmProductionPlan.parse(input);
      const plan = await ledger.call<ProductionPlan>('workspace.getProductionPlan', confirmation);
      if (!plan.batchId) {
        for (const source of plan.sources) {
          if (library.get(source.id, confirmation.projectId).sha256 !== source.sha256) throw new Error('PLAN_SOURCE_CHANGED');
        }
      }
      const result = await ledger.call('confirmProductionPlan', { confirmation, now: Date.now() });
      return { ...result, chat: await ledger.call('workspace.getChat', confirmation) };
    }
    case 'renewSimulationQuote': {
      const p = BatchScope.parse(input);
      const detail = await ledger.call('describeBatch', { batchId: (await scopedBatch(p)).id });
      if (!detail.plan) throw new Error('PLAN_BATCH_REQUIRED');
      for (const source of (detail.plan as ProductionPlan).sources) {
        if (library.get(source.id, p.projectId).sha256 !== source.sha256) throw new Error('PLAN_SOURCE_CHANGED');
      }
      return ledger.call('renewSimulationQuote', { ...p, now: Date.now() });
    }
    case 'receiveSimulationResult':
      return delivery.receive(input);
    case 'previewSimulationResult':
      return delivery.preview(input);
    case 'reviewSimulationResult':
      return delivery.review(input);
    case 'archiveSimulationResult':
      return delivery.archive(input);
    case 'inspectBatch': {
      const p = BatchScope.parse(input);
      await scopedBatch(p);
      return ledger.call('describeBatch', { batchId: p.batchId });
    }
    case 'demoDraft': {
      const p = DemoDraftInput.parse(input);
      await ledger.call('workspace.project', { projectId: p.projectId });
      // A duplicate source event uses exactly the existing development draft.
      const existing = await ledger.call('bySource', p);
      if (existing) return { batchId: existing.id };
      const id = randomUUID();
      const review: Review = {
        reviewId: 'rv-' + id,
        projectId: p.projectId,
        batchId: 'batch-' + id,
        creativeUnitId: 'unit-' + id,
        prompt: '【本地实验】咕嘎与筋肉狗交换工具。这是本地假平台请求，不会生成视频。',
        resources: [],
        route: simulationRoute,
        durationSeconds: 15,
        aspectRatio: '9:16',
        quantity: 1,
      };
      await ledger.call('create', { review, sourceEventId: p.sourceEventId });
      const quote = simulationQuote(review, id, Date.now());
      await ledger.call('requestQuote', { batchId: review.batchId, quoteRequestId: quote.quoteRequestId });
      await ledger.call('receiveQuote', { quote, now: Date.now() });
      return { batchId: review.batchId };
    }
    case 'challenge': {
      const b = await scopedBatch(input);
      const { quote } = await ledger.call('describeBatch', { batchId: b.id });
      if (!quote) throw new Error('QUOTE_REQUIRED');
      return ledger.call('challenge', { batchId: b.id, quoteId: quote.quoteId, now: Date.now() });
    }
    case 'approvedDemo': {
      const { projectId, batchId } = BatchScope.parse({ projectId: input.projectId, batchId: input.batchId });
      if (simulationDispatching) throw new Error('SIMULATION_DISPATCH_BUSY');
      simulationDispatching = true;
      let started = false;
      try {
        await scopedBatch({ projectId, batchId });
        const detail = await ledger.call('describeBatch', { batchId });
        if (detail.attempt) throw new Error('ATTEMPT_ALREADY_EXISTS');
        const plan = detail.plan as ProductionPlan | null;
        for (const source of plan?.sources ?? []) {
          if (library.get(source.id, projectId).sha256 !== source.sha256) throw new Error('PLAN_SOURCE_CHANGED');
        }
        await ledger.call('approve', {
          batchId,
          nonce: input.nonce,
          snapshotHash: input.snapshotHash,
          proof: input.proof,
          now: Date.now(),
        });
        const lease = await ledger.call('lease', { batchId, holder: 'lumi-native-main', now: Date.now() });
        await ledger.call('dispatcher', { running: true });
        started = true;
        fake.scenario = input.ackLoss === true ? 'ack-loss' : 'accepted';
        return await dispatch(ledger, new LocalTransport(fake.origin), {
          batchId,
          attemptId: 'a-' + batchId,
          intentId: 'i-' + batchId,
          holder: 'lumi-native-main',
          epoch: lease.epoch,
          now: Date.now(),
        });
      } finally {
        try {
          if (started) await ledger.call('dispatcher', { running: false });
        } finally {
          fake.scenario = 'accepted';
          simulationDispatching = false;
        }
      }
    }
    case 'reconcileDemo': {
      const b = await scopedBatch(input);
      const a = await ledger.call('attempt', { attemptId: 'a-' + b.id });
      if (!a) throw new Error('ATTEMPT_NOT_FOUND');
      const task = [...fake.tasks.values()].find((t) => t.attemptId === a.id);
      if (!task) return { status: 'unknown', message: '尚未找到原请求的受理证据；继续保留原请求，不重发。' };
      return ledger.call('receipt', {
        attemptId: a.id,
        provider: 'fake',
        accountScope: 'account-demo',
        region: 'local',
        providerTaskId: task.taskId,
      });
    }
    case 'shutdown':
      await closeServices();
      return { closed: true };
    default:
      throw new Error('SERVICE_METHOD_DENIED');
  }
}

process.on('message', async (message: any) => {
  try {
    if (closing && message.method !== 'shutdown') throw new Error('WORKFLOW_PROCESS_UNAVAILABLE');
    const result = await execute(message.method, message.params ?? {});
    if (process.connected)
      process.send?.({ id: message.id, result }, () => {
        if (message.method === 'shutdown' && process.connected) process.disconnect?.();
      });
  } catch (error) {
    if (process.connected)
      process.send?.({ id: message.id, error: error instanceof Error ? error.message : 'SERVICE_ERROR' }, () => undefined);
  }
});
process.on('disconnect', () => {
  void closeServices().finally(() => process.exit(0));
});
