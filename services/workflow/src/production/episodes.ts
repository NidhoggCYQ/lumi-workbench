import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import type { Ledger } from '../db/client.js';
import {
  EpisodeAssetMetaInput,
  EpisodeCompileInput,
  EpisodeComposeInput,
  EpisodeQuoteBatchInput,
  EpisodeUpsertInput,
  EpisodeVoiceImportInput,
  type EpisodeAssetView,
  type EpisodeView,
  type EpisodeVoiceView,
} from '../../../../packages/contracts/src/episodes.js';
import {
  FISHING_PROJECT_ID,
  FANYING_QIYI_PROJECT_ID,
  projectRoles,
  projectVoices,
  type RoleAssetDef,
} from '../../../../packages/contracts/src/project-library.js';
import { VIDEO_GENERATION } from '../../../../packages/contracts/src/video-settings.js';
import { customAudios } from './custom-audios.js';
import { customReferences } from './custom-references.js';
import { burnSubtitles, concatVideos, probeMediaDuration } from './compose.js';
import { safeSegment, type ProductionService } from './service.js';

export type EpisodeServiceDeps = {
  ledger: Ledger;
  source: string;
  home: string;
  desktopDir: string | null;
  production: ProductionService;
};

export function episodeService(deps: EpisodeServiceDeps) {
  const audios = customAudios(deps.home);
  const refs = customReferences(deps.home, path.join(deps.home, '自定义参考图'));

  async function composedRoot(projectId: string) {
    if (projectId === FISHING_PROJECT_ID) {
      return path.join(await deps.production.projectVideoRoot(projectId), '分集成片');
    }
    if (deps.desktopDir) {
      const folder = projectId === FANYING_QIYI_PROJECT_ID ? '凡应-奇异-视频' : '噜咪-视频';
      return path.join(deps.desktopDir, folder, '分集成片');
    }
    return path.join(deps.home, 'episodes-output', projectId);
  }

  async function listEpisodes(projectId: string): Promise<EpisodeView[]> {
    return deps.ledger.call<EpisodeView[]>('episodes.list', { projectId });
  }

  async function getEpisode(projectId: string, episodeId: string): Promise<EpisodeView> {
    return deps.ledger.call<EpisodeView>('episodes.get', { projectId, episodeId });
  }

  async function ensureBuiltinVoices(projectId: string) {
    const defs = projectVoices(projectId);
    if (!defs.length) return;
    const seeded = new Set(await deps.ledger.call<string[]>('episodes.getSeededVoiceKeys', { projectId }));
    const missing = defs.filter((d) => !seeded.has(d.key));
    if (!missing.length) return;
    const existing = await deps.ledger.call<EpisodeVoiceView[]>('episodes.listVoices', { projectId });
    const hadAny = existing.length > 0;
    for (const def of missing) {
      const fullPath = path.join(deps.source, 'resources/materials', def.file);
      if (!existsSync(fullPath)) continue;
      const stored = audios.importFile(projectId, fullPath);
      const probed = await probeMediaDuration(stored.filePath);
      await deps.ledger.call<EpisodeVoiceView>('episodes.saveVoice', {
        id: stored.id,
        projectId,
        name: def.name,
        mime: stored.mime,
        bytes: stored.bytes,
        durationSec: probed ?? def.durationSec,
        setDefault: !hadAny && def.isDefault,
        notes: def.notes,
        filePath: stored.filePath,
      });
      await deps.ledger.call('episodes.recordVoiceSeed', {
        projectId,
        seedKey: def.key,
        voiceId: stored.id,
      });
    }
  }

  async function upsertEpisode(raw: unknown): Promise<EpisodeView> {
    const input = EpisodeUpsertInput.parse(raw);
    if (input.projectId !== FISHING_PROJECT_ID && input.fishing) throw new Error('钓鱼配置仅可用于钓鱼项目。');
    await ensureBuiltinVoices(input.projectId);
    if (input.projectId === FISHING_PROJECT_ID && input.id) {
      // Omitted fields on an external edit are not instructions to clear a script or its shots.
      // Send only validated values, then merge with the current row inside the DB transaction.
      const supplied = raw as Record<string, unknown>;
      const present = (parsed: object, source: Record<string, unknown>) =>
        Object.fromEntries(Object.entries(parsed).filter(([key]) => source[key] !== undefined));
      const patch = present(input, supplied);
      if (input.fishing) patch.fishing = present(input.fishing, supplied.fishing as Record<string, unknown>);
      return deps.ledger.call<EpisodeView>('episodes.upsert', patch);
    }
    return deps.ledger.call<EpisodeView>('episodes.upsert', input);
  }

  async function deleteEpisode(projectId: string, episodeId: string) {
    return deps.ledger.call('episodes.delete', { projectId, episodeId });
  }

  async function listAssets(projectId: string): Promise<EpisodeAssetView[]> {
    const builtinRoles = projectRoles(projectId) as readonly RoleAssetDef[];
    const overrides = await deps.ledger.call<
      {
        assetId: string;
        displayName: string;
        category: string;
        scaleHint: string;
        voiceWhitelist: string;
        notes: string;
        customRefId: string | null;
        previewDataUrl: string | null;
        updatedAt: number;
      }[]
    >('episodes.listAssetMeta', { projectId });
    const byId = new Map(overrides.map((o) => [o.assetId, o]));
    const result: EpisodeAssetView[] = [];
    const seen = new Set<string>();

    const memeRoleIds = new Set(['niulai', 'naiwa', 'meituan-kangaroo']);

    for (const role of builtinRoles) {
      seen.add(role.id);
      const ov = byId.get(role.id);
      result.push({
        assetId: role.id,
        displayName: ov?.displayName ?? role.title,
        builtinTitle: role.title,
        category:
          ov?.category ??
          (role.id.startsWith('animal-')
            ? '动物六视图'
            : role.id.endsWith('-plush')
              ? '毛绒角色'
              : memeRoleIds.has(role.id)
                ? '热梗角色'
                : '原样角色'),
        scaleHint: ov?.scaleHint ?? (role.scaleHint ?? ''),
        voiceWhitelist: ov?.voiceWhitelist ?? (role.voiceWhitelist ?? ''),
        notes: ov?.notes ?? role.summary,
        isBuiltin: true,
        previewUrl: './materials/' + role.preview,
        updatedAt: ov?.updatedAt ?? 0,
      });
    }

    for (const ov of overrides) {
      if (seen.has(ov.assetId)) continue;
      result.push({
        assetId: ov.assetId,
        displayName: ov.displayName,
        builtinTitle: null,
        category: ov.category || '自定义动物',
        scaleHint: ov.scaleHint || '',
        voiceWhitelist: ov.voiceWhitelist || '',
        notes: ov.notes || '',
        isBuiltin: false,
        previewUrl: ov.previewDataUrl ?? null,
        updatedAt: ov.updatedAt,
      });
    }
    return result;
  }

  async function saveAssetMeta(raw: unknown) {
    const input = EpisodeAssetMetaInput.parse(raw);
    return deps.ledger.call('episodes.saveAssetMeta', input);
  }

  async function importAssetImage(raw: {
    projectId: string;
    fileName: string;
    base64: string;
    displayName: string;
    category?: string;
    scaleHint?: string;
    voiceWhitelist?: string;
    notes?: string;
  }) {
    const cleanBase64 = raw.base64.replace(/^data:image\/[a-z0-9.+-]+;base64,/i, '');
    const stored = refs.importUpload(raw.projectId, raw.fileName, cleanBase64);
    const ext = path.extname(raw.fileName).slice(1).toLowerCase();
    const mime = ext === 'png' ? 'image/png' : ext === 'webp' ? 'image/webp' : 'image/jpeg';
    const previewDataUrl = `data:${mime};base64,${cleanBase64}`;
    await deps.ledger.call('episodes.saveAssetMeta', {
      projectId: raw.projectId,
      assetId: stored.id,
      displayName: raw.displayName.trim() || path.basename(raw.fileName, path.extname(raw.fileName)),
      category: raw.category?.trim() || '自定义动物',
      scaleHint: raw.scaleHint?.trim() || '',
      voiceWhitelist: raw.voiceWhitelist?.trim() || '',
      notes: raw.notes?.trim() || '自定义导入动物资产图',
      customRefId: stored.id,
      previewDataUrl,
    });
    return listAssets(raw.projectId);
  }

  async function deleteCustomAsset(projectId: string, assetId: string) {
    await deps.ledger.call('episodes.deleteAssetMeta', { projectId, assetId });
    return listAssets(projectId);
  }

  async function listVoices(projectId: string): Promise<EpisodeVoiceView[]> {
    await ensureBuiltinVoices(projectId);
    return deps.ledger.call<EpisodeVoiceView[]>('episodes.listVoices', { projectId });
  }

  async function importVoice(raw: unknown): Promise<EpisodeVoiceView> {
    const input = EpisodeVoiceImportInput.parse(raw);
    const stored = input.base64
      ? audios.importUpload(input.projectId, input.fileName ?? `${safeSegment(input.name, 'voice')}.mp3`, input.base64)
      : input.filePath
        ? audios.importFile(input.projectId, input.filePath)
        : (() => {
            throw new Error('AUDIO_SOURCE_REQUIRED');
          })();
    const durationSec = await probeMediaDuration(stored.filePath);
    return deps.ledger.call<EpisodeVoiceView>('episodes.saveVoice', {
      id: stored.id,
      projectId: input.projectId,
      name: input.name,
      mime: stored.mime,
      bytes: stored.bytes,
      durationSec,
      setDefault: input.setDefault,
      notes: input.notes ?? '',
      filePath: stored.filePath,
    });
  }

  async function setDefaultVoice(projectId: string, voiceId: string | null) {
    return deps.ledger.call<EpisodeVoiceView[]>('episodes.setDefaultVoice', { projectId, voiceId });
  }

  async function deleteVoice(projectId: string, voiceId: string) {
    return deps.ledger.call<EpisodeVoiceView[]>('episodes.deleteVoice', { projectId, voiceId });
  }

  async function readVoiceDataUrl(projectId: string, voiceId: string) {
    const ref = audios.get(projectId, voiceId);
    return { id: voiceId, mime: ref.mime, dataUrl: `data:${ref.mime};base64,${ref.bytes.toString('base64')}` };
  }

  async function quoteEpisodes(raw: unknown) {
    const input = EpisodeQuoteBatchInput.parse(raw);
    const episodes = await listEpisodes(input.projectId);
    const selected = episodes.filter((ep) => input.episodeIds.includes(ep.id));
    if (!selected.length) throw new Error('EPISODE_NOT_FOUND');
    const fishing = input.projectId === FISHING_PROJECT_ID;
    if (fishing) {
      if (selected.length !== input.episodeIds.length) throw new Error('请重新选择当前项目中的分集。');
      if (selected.some((ep) => ep.modelId !== input.modelId)) throw new Error('请按分集所选模型分别报价。');
      if (input.shotFilter?.some((ref) => !selected.some((ep) => ep.id === ref.episodeId && ep.shots.some((s) => s.id === ref.shotId)))) {
        throw new Error('选中的镜头不属于本批次，请重新选择。');
      }
    }

    const filterSet = input.shotFilter ? new Set(input.shotFilter.map((f) => `${f.episodeId}:${f.shotId}`)) : null;
    const voices = await listVoices(input.projectId);
    const defaultVoiceId = voices.find((v) => v.isDefault)?.id ?? null;

    const quoteItems: {
      episodeId: string;
      shotId: string;
      title: string;
      storyId: string;
      prompt: string;
      durationSeconds: number;
      aspectRatio: '9:16' | '16:9' | '1:1';
      roles: string[];
      audios: string[];
    }[] = [];

    for (const ep of selected) {
      for (const shot of ep.shots) {
        if (filterSet && !filterSet.has(`${ep.id}:${shot.id}`)) continue;
        if (!filterSet && shot.jobState === 'SAVED') continue;
        if (fishing && shot.jobState && ['APPROVED', 'SENDING', 'ACCEPTED', 'RUNNING', 'SUCCEEDED', 'UNKNOWN'].includes(shot.jobState)) {
          throw new Error('已有任务仍在进行或状态待核对，请先查原任务。');
        }
        if (fishing && input.modelId === 'wan-3.0' && shot.durationSeconds > 30)
          throw new Error('Wan 3.0 每镜最多 30 秒，请缩短或拆分镜头。');
        if (fishing && !shot.prompt.trim()) throw new Error(`第 ${ep.episodeNo} 集的镜头 ${shot.shotNo} 还没填写提示词。`);
        if (!shot.prompt.trim()) throw new Error(`EPISODE_SHOT_PROMPT_EMPTY:EP${ep.episodeNo}-S${shot.shotNo}`);
        const roles = shot.roles.length ? shot.roles : ep.assetIds;
        let resolvedVoices: string[] = [];
        if (shot.useEpisodeVoice) {
          const rawVoices =
            shot.voiceAudioIds && shot.voiceAudioIds.length > 0
              ? shot.voiceAudioIds
              : shot.voiceAudioId
                ? [shot.voiceAudioId]
                : ep.voiceAudioIds && ep.voiceAudioIds.length > 0
                  ? ep.voiceAudioIds
                  : ep.voiceAudioId
                    ? [ep.voiceAudioId]
                    : !fishing && defaultVoiceId
                      ? [defaultVoiceId]
                      : [];
          resolvedVoices = [...new Set(rawVoices)].slice(0, 5);
        }
        if (fishing && resolvedVoices.length) {
          if (input.modelId !== 'happywan') throw new Error('Wan 3.0 不会传入参考配音，请取消该镜头配音或改用 HappyWan。');
          const selectedVoices = resolvedVoices.map((id) => voices.find((v) => v.id === id));
          if (selectedVoices.some((v) => !v)) throw new Error('缺少本项目参考音频，请重新选择。');
          if (selectedVoices.reduce((total, v) => total + (v?.durationSec ?? 0), 0) > 45) throw new Error('单镜参考音频总时长超过 45 秒。');
        }
        quoteItems.push({
          episodeId: ep.id,
          shotId: shot.id,
          title: `E${String(ep.episodeNo).padStart(2, '0')}S${shot.shotNo}-${safeSegment(shot.title || ep.title, '镜头')}`.slice(0, 40),
          storyId: fishing ? ep.fishing!.storyId : ep.projectId === FANYING_QIYI_PROJECT_ID ? 'qiyi-adventure' : 'tool-replace',
          prompt: shot.prompt,
          durationSeconds: shot.durationSeconds,
          aspectRatio: shot.aspectRatio,
          roles,
          audios: input.modelId === 'happywan' ? resolvedVoices : [],
        });
      }
    }

    if (fishing && !quoteItems.length) throw new Error('没有可报价的镜头，请先添加分镜或选择单镜重做。');
    if (fishing && quoteItems.length > 20) throw new Error('一批最多报价 20 个镜头，请分批选择。');
    if (!quoteItems.length) throw new Error('EPISODE_NO_PENDING_SHOTS');
    if (quoteItems.length > 20) throw new Error('EPISODE_QUOTE_BATCH_TOO_LARGE');

    let chatId = input.chatId;
    if (!chatId) {
      const summary = await deps.ledger.call<{ chats: { id: string; projectId: string; title: string }[] }>('workspace.summary');
      const existingChat = summary.chats.find((c) => c.projectId === input.projectId && c.title === '分集批量生产');
      if (existingChat) {
        chatId = existingChat.id;
      } else {
        const created = await deps.ledger.call<{ id: string }>('workspace.newChat', {
          projectId: input.projectId,
          title: '分集批量生产',
        });
        chatId = created.id;
      }
    }

    const quote = await deps.production.quote(
      {
        projectId: input.projectId,
        id: chatId,
        assistantId: 'episodes-' + Date.now(),
        sessionId: chatId,
      },
      {
        modelId: input.modelId,
        resolution: VIDEO_GENERATION.resolution,
        batchDate: input.batchDate,
        newBatch: input.newBatch,
        items: quoteItems.map((it) => ({
          title: it.title,
          storyId: it.storyId,
          prompt: it.prompt,
          durationSeconds: it.durationSeconds,
          aspectRatio: it.aspectRatio,
          roles: it.roles,
          ...(it.audios.length ? { audios: it.audios } : {}),
        })),
      },
    );

    await deps.ledger.call('episodes.bindShotQuotes', {
      projectId: input.projectId,
      ...(fishing ? { revisions: Object.fromEntries(selected.map((ep) => [ep.id, ep.updatedAt])) } : {}),
      bindings: quoteItems.map((it, idx) => ({
        episodeId: it.episodeId,
        shotId: it.shotId,
        quoteId: quote.quoteId,
        quoteItemNo: idx + 1,
      })),
    });

    return {
      chatId,
      quote,
      boundShots: quoteItems.map((it, idx) => ({
        itemNo: idx + 1,
        episodeId: it.episodeId,
        shotId: it.shotId,
        title: it.title,
        hasVoiceAudio: it.audios.length > 0,
        voiceAudioCount: it.audios.length,
        ...(fishing ? { storyId: it.storyId, roleIds: [...new Set(it.roles)], voiceIds: it.audios, prompt: it.prompt } : {}),
      })),
    };
  }

  async function confirmEpisodeQuote(raw: {
    projectId: string;
    chatId: string;
    quoteId: string;
    userConfirmation: string;
    itemNumbers?: number[];
  }) {
    return deps.production.confirmExternal(
      {
        projectId: raw.projectId,
        id: raw.chatId,
        assistantId: 'episodes-confirm-' + Date.now(),
        sessionId: raw.chatId,
      },
      {
        quoteId: raw.quoteId,
        userConfirmation: raw.userConfirmation,
        ...(raw.itemNumbers ? { itemNumbers: raw.itemNumbers } : {}),
      },
      'episodes-board',
    );
  }

  async function composeEpisode(raw: unknown) {
    const input = EpisodeComposeInput.parse(raw);
    const ep = await getEpisode(input.projectId, input.episodeId);
    const savedPaths = ep.shots
      .slice()
      .sort((a, b) => a.shotNo - b.shotNo)
      .map((s) => s.filePath)
      .filter((p): p is string => Boolean(p && existsSync(p)));
    if (!savedPaths.length || savedPaths.length < ep.shots.length) {
      throw new Error('EPISODE_SHOTS_NOT_ALL_SAVED');
    }

    const outDir = await composedRoot(input.projectId);
    mkdirSync(outDir, { recursive: true });
    const baseName =
      (ep.fishing ? safeSegment(ep.fishing.code || ep.id, ep.id) + '-' : '') +
      `第${String(ep.episodeNo).padStart(2, '0')}集-${safeSegment(ep.title, '未命名')}`;
    const cleanPath = path.join(outDir, `${baseName}-纯净拼接.mp4`);
    const clean = await concatVideos(savedPaths, cleanPath);

    let subtitledPath: string | null = null;
    let finalDuration = clean.durationSec;
    if (input.burnSubtitles && ep.subtitles.length > 0) {
      const subOut = path.join(outDir, `${baseName}-成片带字幕.mp4`);
      const sub = await burnSubtitles(clean.filePath, ep.subtitles, subOut);
      subtitledPath = sub.filePath;
      finalDuration = sub.durationSec ?? finalDuration;
    }

    if (ep.fishing) {
      const brief = ep.fishing;
      const details = [
        '钓鱼：巨物猎手 / ' + ep.title,
        '素材编号　' + (brief.code || ep.id),
        'AI 原片　' + path.basename(clean.filePath),
        brief.ending === 'gameplay' ? '交付状态　AI 段待接实机，请单独剪辑' : '交付状态　剧情收尾，待人工审核',
        ...(brief.ending === 'gameplay'
          ? [
              '录屏　' + (brief.recording || '待补'),
              '入点与出点　' + (brief.timeRange || '待补'),
              '画面与声音衔接　' + (brief.transition || '待补'),
            ]
          : []),
        '行动提示　' + (brief.action || '按实际落地入口核实'),
        '复盘备注　' + brief.review,
      ];
      writeFileSync(path.join(outDir, path.basename(clean.filePath, '.mp4') + '-剪辑单-' + Date.now() + '.txt'), details.join('\r\n'), {
        flag: 'wx',
      });
    }
    return deps.ledger.call<EpisodeView>('episodes.markComposed', {
      projectId: input.projectId,
      episodeId: input.episodeId,
      composedPath: clean.filePath,
      composedSubtitledPath: subtitledPath,
      composedDurationSec: finalDuration,
    });
  }

  async function compileEpisodes(raw: unknown) {
    const input = EpisodeCompileInput.parse(raw);
    const all = await listEpisodes(input.projectId);
    const chosen = input.episodeIds
      .map((id) => all.find((e) => e.id === id))
      .filter((e): e is EpisodeView => Boolean(e));
    if (chosen.length < 2) throw new Error('COMPILE_NEEDS_AT_LEAST_TWO_EPISODES');

    const files = chosen.map((ep) => {
      const pick = input.useSubtitled ? (ep.composedSubtitledPath ?? ep.composedPath) : (ep.composedPath ?? ep.composedSubtitledPath);
      if (!pick || !existsSync(pick)) throw new Error(`EPISODE_NOT_COMPOSED:EP${ep.episodeNo}`);
      return pick;
    });
    const outDir = await composedRoot(input.projectId);
    mkdirSync(outDir, { recursive: true });
    const outPath = path.join(outDir, `${safeSegment(input.title, '大合集')}.mp4`);
    const result = await concatVideos(files, outPath);
    return {
      title: input.title,
      episodeCount: chosen.length,
      filePath: result.filePath,
      durationSec: result.durationSec,
    };
  }

  function readLocalAssetDataUrl(projectId: string, relFile: string) {
    const full = path.join(deps.source, 'resources/materials', relFile);
    if (!existsSync(full)) return null;
    const ext = path.extname(full).slice(1).toLowerCase();
    const mime = ext === 'png' ? 'image/png' : ext === 'webp' ? 'image/webp' : 'image/jpeg';
    return `data:${mime};base64,${readFileSync(full).toString('base64')}`;
  }

  return {
    listEpisodes,
    getEpisode,
    upsertEpisode,
    deleteEpisode,
    listAssets,
    saveAssetMeta,
    importAssetImage,
    deleteCustomAsset,
    listVoices,
    importVoice,
    setDefaultVoice,
    deleteVoice,
    readVoiceDataUrl,
    quoteEpisodes,
    confirmEpisodeQuote,
    composeEpisode,
    compileEpisodes,
    readLocalAssetDataUrl,
  };
}

export type EpisodeService = ReturnType<typeof episodeService>;
