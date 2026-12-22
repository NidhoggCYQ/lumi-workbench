import type Database from 'better-sqlite3';
import { randomUUID } from 'node:crypto';
import { FISHING_PROJECT_ID } from '../../../../packages/contracts/src/project-library.js';
import { FishingBrief, type EpisodeShot, type EpisodeSubtitleLine } from '../../../../packages/contracts/src/episodes.js';

type Params = Record<string, any>;

type EpisodeRow = {
  id: string;
  projectId: string;
  episodeNo: number;
  title: string;
  openingLine: string;
  summary: string;
  seriesMode: 'standalone' | 'serial';
  linkedPrevEpisodeId: string | null;
  fishingJson: string | null;
  modelId: 'happywan' | 'wan-3.0';
  scriptText: string;
  assetIdsJson: string;
  voiceAudioId: string | null;
  voiceAudioIdsJson: string;
  shotsJson: string;
  subtitlesJson: string;
  composedPath: string | null;
  composedSubtitledPath: string | null;
  composedDurationSec: number | null;
  createdAt: number;
  updatedAt: number;
};

type AssetMetaRow = {
  projectId: string;
  assetId: string;
  displayName: string;
  category: string;
  scaleHint: string;
  voiceWhitelist: string;
  notes: string;
  customRefId: string | null;
  previewDataUrl: string | null;
  updatedAt: number;
};

type VoiceRow = {
  id: string;
  projectId: string;
  name: string;
  mime: string;
  bytes: number;
  durationSec: number | null;
  isDefault: number;
  notes: string;
  filePath: string;
  createdAt: number;
};

// Runs inside the single SQLite DB worker.
export function episodeCommands(db: Database.Database, workspace: ReturnType<typeof import('./workspace.js').workspaceCommands>) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS episodes (
      id TEXT PRIMARY KEY,
      projectId TEXT NOT NULL REFERENCES workspace_projects(id),
      episodeNo INTEGER NOT NULL,
      title TEXT NOT NULL,
      openingLine TEXT NOT NULL DEFAULT '',
      summary TEXT NOT NULL DEFAULT '',
      seriesMode TEXT NOT NULL DEFAULT 'standalone',
      linkedPrevEpisodeId TEXT,
      modelId TEXT NOT NULL DEFAULT 'happywan',
      scriptText TEXT NOT NULL DEFAULT '',
      assetIdsJson TEXT NOT NULL DEFAULT '[]',
      voiceAudioId TEXT,
      voiceAudioIdsJson TEXT NOT NULL DEFAULT '[]',
      shotsJson TEXT NOT NULL DEFAULT '[]',
      subtitlesJson TEXT NOT NULL DEFAULT '[]',
      composedPath TEXT,
      composedSubtitledPath TEXT,
      composedDurationSec REAL,
      createdAt INTEGER NOT NULL,
      updatedAt INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS episodes_by_project ON episodes(projectId, episodeNo, createdAt);

    CREATE TABLE IF NOT EXISTS fishing_episode_quotes (
      quoteId TEXT NOT NULL, itemNo INTEGER NOT NULL, episodeId TEXT NOT NULL, shotId TEXT NOT NULL,
      PRIMARY KEY (quoteId,itemNo)
    );
    CREATE TABLE IF NOT EXISTS episode_assets (
      projectId TEXT NOT NULL REFERENCES workspace_projects(id),
      assetId TEXT NOT NULL,
      displayName TEXT NOT NULL,
      category TEXT NOT NULL DEFAULT '动物资产',
      scaleHint TEXT NOT NULL DEFAULT '',
      voiceWhitelist TEXT NOT NULL DEFAULT '',
      notes TEXT NOT NULL DEFAULT '',
      customRefId TEXT,
      previewDataUrl TEXT,
      updatedAt INTEGER NOT NULL,
      PRIMARY KEY (projectId, assetId)
    );

    CREATE TABLE IF NOT EXISTS episode_voices (
      id TEXT NOT NULL,
      projectId TEXT NOT NULL REFERENCES workspace_projects(id),
      name TEXT NOT NULL,
      mime TEXT NOT NULL,
      bytes INTEGER NOT NULL,
      durationSec REAL,
      isDefault INTEGER NOT NULL DEFAULT 0,
      notes TEXT NOT NULL DEFAULT '',
      filePath TEXT NOT NULL,
      createdAt INTEGER NOT NULL,
      PRIMARY KEY (projectId, id)
    );

    CREATE TABLE IF NOT EXISTS episode_voice_seeds (
      projectId TEXT NOT NULL REFERENCES workspace_projects(id),
      seedKey TEXT NOT NULL,
      voiceId TEXT NOT NULL,
      createdAt INTEGER NOT NULL,
      PRIMARY KEY (projectId, seedKey)
    );
  `);

  const episodeCols = new Set(
    (db.prepare('PRAGMA table_info(episodes)').all() as { name: string }[]).map((c) => c.name),
  );
  if (!episodeCols.has('voiceAudioIdsJson')) {
    db.exec("ALTER TABLE episodes ADD COLUMN voiceAudioIdsJson TEXT NOT NULL DEFAULT '[]'");
  }

  if (!episodeCols.has('fishingJson')) {
    db.exec('ALTER TABLE episodes ADD COLUMN fishingJson TEXT');
  }

  function normalizeVoiceIds(ids: unknown, fallbackSingle?: string | null): string[] {
    const out: string[] = [];
    if (Array.isArray(ids)) {
      for (const item of ids) {
        if (typeof item === 'string' && item && !out.includes(item)) out.push(item);
        if (out.length >= 5) break;
      }
    }
    if (!out.length && typeof fallbackSingle === 'string' && fallbackSingle) {
      out.push(fallbackSingle);
    }
    return out;
  }

  function hydrateEpisode(row: EpisodeRow) {
    const shots = JSON.parse(row.shotsJson) as EpisodeShot[];
    const subtitles = JSON.parse(row.subtitlesJson) as EpisodeSubtitleLine[];
    const assetIds = JSON.parse(row.assetIdsJson) as string[];
    const voiceAudioIds = normalizeVoiceIds(
      row.voiceAudioIdsJson ? JSON.parse(row.voiceAudioIdsJson) : [],
      row.voiceAudioId,
    );
    const shotViews = shots.map((shot) => {
      let job: Params | undefined;
      if (shot.jobId) {
        job = db.prepare('SELECT * FROM video_jobs WHERE id=? AND projectId=?').get(shot.jobId, row.projectId) as Params | undefined;
      }
      if (!job && shot.quoteId && shot.quoteItemNo) {
        job = db
          .prepare('SELECT * FROM video_jobs WHERE quoteId=? AND itemNo=? AND projectId=?')
          .get(shot.quoteId, shot.quoteItemNo, row.projectId) as Params | undefined;
      }
      let quoteItemFen = 0;
      if (!job && shot.quoteId && shot.quoteItemNo) {
        const q = db.prepare('SELECT itemsJson FROM video_quotes WHERE id=? AND projectId=?').get(shot.quoteId, row.projectId) as
          | { itemsJson: string }
          | undefined;
        if (q) {
          const items = JSON.parse(q.itemsJson) as { no: number; amountFen: number }[];
          quoteItemFen = items.find((i) => i.no === shot.quoteItemNo)?.amountFen ?? 0;
        }
      }
      const shotVoiceIds = normalizeVoiceIds(shot.voiceAudioIds, shot.voiceAudioId ?? null);
      return {
        ...shot,
        voiceAudioId: shotVoiceIds[0] ?? null,
        voiceAudioIds: shotVoiceIds,
        jobId: job ? String(job.id) : (shot.jobId ?? null),
        jobState: job ? String(job.state) : shot.quoteId ? 'QUOTED' : null,
        filePath: job?.filePath ? String(job.filePath) : null,
        amountFen: job ? Number(job.amountFen ?? 0) : quoteItemFen,
        actualFen: job && (job.state === 'SAVED' || job.state === 'SUCCEEDED') ? Number(job.amountFen ?? 0) : null,
        errorCode: job?.errorCode ? String(job.errorCode) : null,
        errorMessage: job?.errorMessage ? String(job.errorMessage) : null,
      };
    });

    const scriptDone = Boolean(row.title.trim() && (row.openingLine.trim() || row.scriptText.trim()));
    const assetsDone =
      assetIds.length > 0 ||
      shotViews.some((s) => s.roles.length > 0) ||
      (row.projectId === FISHING_PROJECT_ID && (voiceAudioIds.length > 0 || shotViews.length > 0));
    const storyboardDone = shotViews.length > 0 && shotViews.every((s) => s.prompt.trim().length > 0);

    const terminalFailStates = new Set(['FAILED', 'REJECTED', 'CANCELLED', 'EXPIRED', 'VOID_NOT_CREATED']);
    const savedCount = shotViews.filter((s) => s.jobState === 'SAVED' || (s.jobState === 'SUCCEEDED' && Boolean(s.filePath))).length;
    const anyFailed = shotViews.some((s) => s.jobState !== null && terminalFailStates.has(s.jobState));
    const anyRunning = shotViews.some(
      (s) => s.jobState !== null && ['QUOTED', 'APPROVED', 'SENDING', 'ACCEPTED', 'RUNNING', 'SUCCEEDED', 'UNKNOWN'].includes(s.jobState),
    );
    const videoStage =
      shotViews.length > 0 && savedCount === shotViews.length
        ? 'done'
        : anyFailed
          ? 'failed'
          : anyRunning || savedCount > 0
            ? 'active'
            : 'idle';
    const composeStage = row.composedSubtitledPath || row.composedPath ? 'done' : 'idle';

    const stages = {
      script: scriptDone ? 'done' : 'idle',
      assets: assetsDone ? 'done' : 'idle',
      storyboard: storyboardDone ? 'done' : 'idle',
      video: videoStage,
      compose: composeStage,
    } as const;

    const doneSteps =
      (stages.script === 'done' ? 1 : 0) +
      (stages.assets === 'done' ? 1 : 0) +
      (stages.storyboard === 'done' ? 1 : 0) +
      (stages.video === 'done' ? 1 : stages.video === 'active' && shotViews.length ? savedCount / shotViews.length : 0) +
      (stages.compose === 'done' ? 1 : 0);
    const progressPct = Math.round((doneSteps / 5) * 100);
    const status =
      stages.compose === 'done'
        ? 'ready'
        : stages.video === 'failed'
          ? 'failed'
          : stages.video === 'active' || stages.video === 'done' || stages.storyboard === 'done'
            ? 'in_progress'
            : 'draft';
    const costFen = shotViews.reduce((sum, s) => sum + (s.actualFen ?? s.amountFen ?? 0), 0);

    return {
      id: row.id,
      projectId: row.projectId,
      episodeNo: row.episodeNo,
      title: row.title,
      openingLine: row.openingLine,
      summary: row.summary,
      seriesMode: row.seriesMode,
      linkedPrevEpisodeId: row.linkedPrevEpisodeId,
      ...(row.projectId === FISHING_PROJECT_ID ? { fishing: FishingBrief.parse(JSON.parse(row.fishingJson ?? '{}')) } : {}),
      modelId: row.modelId,
      scriptText: row.scriptText,
      assetIds,
      voiceAudioId: voiceAudioIds[0] ?? null,
      voiceAudioIds,
      shots: shotViews,
      subtitles,
      stages,
      status,
      progressPct,
      costFen,
      composedPath: row.composedPath,
      composedSubtitledPath: row.composedSubtitledPath,
      composedDurationSec: row.composedDurationSec,
      createdAt: row.createdAt,
      updatedAt: row.updatedAt,
    };
  }

  function getRow(projectId: string, episodeId: string): EpisodeRow {
    const row = db.prepare('SELECT * FROM episodes WHERE id=? AND projectId=?').get(episodeId, projectId) as EpisodeRow | undefined;
    if (!row) throw new Error('EPISODE_NOT_FOUND');
    return row;
  }

  function execute(method: string, p: Params): unknown {
    switch (method) {
      case 'episodes.list': {
        workspace('workspace.project', { projectId: p.projectId });
        const rows = db
          .prepare('SELECT * FROM episodes WHERE projectId=? ORDER BY episodeNo ASC, createdAt ASC')
          .all(p.projectId) as EpisodeRow[];
        return rows.map(hydrateEpisode);
      }
      case 'episodes.get': {
        workspace('workspace.project', { projectId: p.projectId });
        return hydrateEpisode(getRow(p.projectId, p.episodeId));
      }
      case 'episodes.upsert': {
        workspace('workspace.project', { projectId: p.projectId });
        const now = Date.now();
        return db
          .transaction(() => {
            const existing = p.id
              ? (db.prepare('SELECT * FROM episodes WHERE id=? AND projectId=?').get(p.id, p.projectId) as EpisodeRow | undefined)
              : undefined;
            const fishing = p.projectId === FISHING_PROJECT_ID;
            if (fishing && existing) {
              p = {
                openingLine: existing.openingLine,
                summary: existing.summary,
                seriesMode: existing.seriesMode,
                modelId: existing.modelId,
                scriptText: existing.scriptText,
                assetIds: JSON.parse(existing.assetIdsJson),
                shots: JSON.parse(existing.shotsJson),
                subtitles: JSON.parse(existing.subtitlesJson),
                ...p,
              };
            }
            const sourceId =
              p.linkedPrevEpisodeId === undefined && fishing ? (existing?.linkedPrevEpisodeId ?? null) : (p.linkedPrevEpisodeId ?? null);
            if (fishing && sourceId) {
              const seen = new Set<string>(p.id ? [p.id] : []);
              let ancestor: string | null = sourceId;
              while (ancestor) {
                if (seen.has(ancestor)) throw new Error('不能把本集或它的后续集设为来源。');
                seen.add(ancestor);
                ancestor = getRow(p.projectId, ancestor).linkedPrevEpisodeId;
              }
            }
            const brief = fishing ? FishingBrief.parse({ ...JSON.parse(existing?.fishingJson ?? '{}'), ...p.fishing }) : null;
            let invalidateComposition = false;
            if (fishing) {
              const previous = existing ? hydrateEpisode(existing) : null;
              const episodeVoices =
                p.voiceAudioIds !== undefined || p.voiceAudioId !== undefined
                  ? normalizeVoiceIds(p.voiceAudioIds, p.voiceAudioIds === undefined ? p.voiceAudioId : null)
                  : (previous?.voiceAudioIds ?? []);
              const ids = new Set<string>();
              const nextShots = (p.shots ?? []) as EpisodeShot[];
              p.shots = nextShots.map((shot) => {
                if (ids.has(shot.id)) throw new Error('请使用不同的镜头编号。');
                ids.add(shot.id);
                const old = previous?.shots.find((s) => s.id === shot.id);
                const signature = (s: EpisodeShot, model: string, assets: string[], voices: string[], story: string) =>
                  JSON.stringify([
                    model,
                    story,
                    s.prompt,
                    s.durationSeconds,
                    s.aspectRatio,
                    s.roles.length ? s.roles : assets,
                    s.useEpisodeVoice ? (s.voiceAudioIds?.length ? s.voiceAudioIds : s.voiceAudioId ? [s.voiceAudioId] : voices) : [],
                  ]);
                const same =
                  previous &&
                  old &&
                  signature(old, previous.modelId, previous.assetIds, previous.voiceAudioIds, previous.fishing!.storyId) ===
                    signature(shot, p.modelId, p.assetIds ?? [], episodeVoices, brief!.storyId);
                if (!same) invalidateComposition = true;
                return {
                  ...shot,
                  quoteId: same ? old?.quoteId : null,
                  quoteItemNo: same ? old?.quoteItemNo : null,
                  jobId: same ? old?.jobId : null,
                };
              });
              if (
                previous &&
                (previous.shots.map((s) => s.id).join(',') !== nextShots.map((s) => s.id).join(',') ||
                  JSON.stringify(previous.subtitles) !== JSON.stringify(p.subtitles))
              )
                invalidateComposition = true;
              if (previous) {
                for (const old of previous.shots) {
                  if (
                    old.jobState &&
                    ['APPROVED', 'SENDING', 'ACCEPTED', 'RUNNING', 'SUCCEEDED', 'UNKNOWN'].includes(old.jobState) &&
                    !(p.shots as EpisodeShot[]).some((s) => s.id === old.id && s.quoteId === old.quoteId)
                  ) {
                    throw new Error('该镜头仍在处理或状态待核对，请先查原任务。');
                  }
                }
              }
            }
            if (existing) {
              const existingVoiceIds = normalizeVoiceIds(
                existing.voiceAudioIdsJson ? JSON.parse(existing.voiceAudioIdsJson) : [],
                existing.voiceAudioId,
              );
              const nextVoiceIds =
                p.voiceAudioIds !== undefined
                  ? normalizeVoiceIds(p.voiceAudioIds)
                  : p.voiceAudioId !== undefined
                    ? normalizeVoiceIds([], p.voiceAudioId)
                    : existingVoiceIds;
              db.prepare(
                'UPDATE episodes SET episodeNo=?, title=?, openingLine=?, summary=?, seriesMode=?, linkedPrevEpisodeId=?, modelId=?, scriptText=?, assetIdsJson=?, voiceAudioId=?, voiceAudioIdsJson=?, shotsJson=?, subtitlesJson=?, updatedAt=? WHERE id=? AND projectId=?',
              ).run(
                p.episodeNo ?? existing.episodeNo,
                p.title,
                p.openingLine ?? '',
                p.summary ?? '',
                p.seriesMode ?? 'standalone',
                sourceId,
                p.modelId ?? 'happywan',
                p.scriptText ?? '',
                JSON.stringify(p.assetIds ?? []),
                nextVoiceIds[0] ?? null,
                JSON.stringify(nextVoiceIds),
                JSON.stringify(p.shots ?? []),
                JSON.stringify(p.subtitles ?? []),
                fishing ? Math.max(now, existing.updatedAt + 1) : now,
                existing.id,
                p.projectId,
              );
              if (brief) {
                db.prepare('UPDATE episodes SET fishingJson=? WHERE id=? AND projectId=?').run(
                  JSON.stringify(brief),
                  existing.id,
                  p.projectId,
                );
                if (invalidateComposition)
                  db.prepare(
                    'UPDATE episodes SET composedPath=NULL, composedSubtitledPath=NULL, composedDurationSec=NULL WHERE id=? AND projectId=?',
                  ).run(existing.id, p.projectId);
              }
              return hydrateEpisode(getRow(p.projectId, existing.id));
            }
            const maxNo =
              (db.prepare('SELECT COALESCE(MAX(episodeNo), 0) FROM episodes WHERE projectId=?').pluck().get(p.projectId) as number) ?? 0;
            const id = p.id ?? 'ep-' + randomUUID().slice(0, 8);
            const episodeNo = p.episodeNo ?? maxNo + 1;
            const defaultVoice =
              (db
                .prepare('SELECT id FROM episode_voices WHERE projectId=? AND isDefault=1 LIMIT 1')
                .pluck()
                .get(p.projectId) as string | undefined) ?? null;
            const initialVoiceIds =
              p.voiceAudioIds !== undefined
                ? normalizeVoiceIds(p.voiceAudioIds)
                : p.voiceAudioId !== undefined
                  ? normalizeVoiceIds([], p.voiceAudioId)
                  : normalizeVoiceIds([], fishing ? null : defaultVoice);
            db.prepare(
              'INSERT INTO episodes (id, projectId, episodeNo, title, openingLine, summary, seriesMode, linkedPrevEpisodeId, modelId, scriptText, assetIdsJson, voiceAudioId, voiceAudioIdsJson, shotsJson, subtitlesJson, createdAt, updatedAt) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
            ).run(
              id,
              p.projectId,
              episodeNo,
              p.title,
              p.openingLine ?? '',
              p.summary ?? '',
              p.seriesMode ?? 'standalone',
              sourceId,
              p.modelId ?? 'happywan',
              p.scriptText ?? '',
              JSON.stringify(p.assetIds ?? []),
              initialVoiceIds[0] ?? null,
              JSON.stringify(initialVoiceIds),
              JSON.stringify(p.shots ?? []),
              JSON.stringify(p.subtitles ?? []),
              now,
              now,
            );
            if (brief) {
              db.prepare('UPDATE episodes SET fishingJson=? WHERE id=? AND projectId=?').run(JSON.stringify(brief), id, p.projectId);
            }
            return hydrateEpisode(getRow(p.projectId, id));
          })
          .immediate();
      }
      case 'episodes.delete': {
        workspace('workspace.project', { projectId: p.projectId });
        const target = getRow(p.projectId, p.episodeId);
        if (p.projectId === FISHING_PROJECT_ID) {
          if (
            hydrateEpisode(target).shots.some(
              (s) => s.jobState && ['APPROVED', 'SENDING', 'ACCEPTED', 'RUNNING', 'SUCCEEDED', 'UNKNOWN'].includes(s.jobState),
            )
          ) {
            throw new Error('该集有未完成或待核对的任务，请先查原任务。');
          }
          db.prepare('UPDATE episodes SET linkedPrevEpisodeId=NULL, updatedAt=? WHERE projectId=? AND linkedPrevEpisodeId=?').run(
            Date.now(),
            p.projectId,
            p.episodeId,
          );
        }
        db.prepare('DELETE FROM episodes WHERE id=? AND projectId=?').run(p.episodeId, p.projectId);
        return { deleted: true, id: p.episodeId };
      }
      case 'episodes.bindShotQuotes': {
        workspace('workspace.project', { projectId: p.projectId });
        const now = Date.now();
        return db
          .transaction(() => {
            const bindings = p.bindings as { episodeId: string; shotId: string; quoteId: string; quoteItemNo: number }[];
            const byEp = new Map<string, typeof bindings>();
            for (const b of bindings) {
              const list = byEp.get(b.episodeId) ?? [];
              list.push(b);
              byEp.set(b.episodeId, list);
            }
            for (const [epId, list] of byEp) {
              const row = getRow(p.projectId, epId);
              const shots = JSON.parse(row.shotsJson) as EpisodeShot[];
              if (p.projectId === FISHING_PROJECT_ID) {
                if (p.revisions?.[epId] !== row.updatedAt || list.some((ref) => !shots.some((s) => s.id === ref.shotId))) {
                  throw new Error('报价过程中分集已被修改，重新打开核对后再报价。');
                }
                if (
                  hydrateEpisode(row).shots.some(
                    (s) =>
                      list.some((ref) => ref.shotId === s.id) &&
                      s.jobState &&
                      ['APPROVED', 'SENDING', 'ACCEPTED', 'RUNNING', 'SUCCEEDED', 'UNKNOWN'].includes(s.jobState),
                  )
                ) {
                  throw new Error('该镜头正在处理，请先查原任务。');
                }
                db.prepare(
                  'UPDATE episodes SET composedPath=NULL,composedSubtitledPath=NULL,composedDurationSec=NULL WHERE id=? AND projectId=?',
                ).run(epId, p.projectId);
              }
              const next = shots.map((shot) => {
                const hit = list.find((b) => b.shotId === shot.id);
                if (!hit) return shot;
                if (p.projectId === FISHING_PROJECT_ID) {
                  db.prepare('INSERT INTO fishing_episode_quotes (quoteId,itemNo,episodeId,shotId) VALUES (?,?,?,?)').run(
                    hit.quoteId,
                    hit.quoteItemNo,
                    epId,
                    shot.id,
                  );
                }
                return { ...shot, quoteId: hit.quoteId, quoteItemNo: hit.quoteItemNo, jobId: null };
              });
              db.prepare('UPDATE episodes SET shotsJson=?, updatedAt=? WHERE id=? AND projectId=?').run(
                JSON.stringify(next),
                p.projectId === FISHING_PROJECT_ID ? Math.max(now, row.updatedAt + 1) : now,
                epId,
                p.projectId,
              );
            }
            return { updated: bindings.length };
          })
          .immediate();
      }
      case 'episodes.markComposed': {
        workspace('workspace.project', { projectId: p.projectId });
        const row = getRow(p.projectId, p.episodeId);
        db.prepare(
          'UPDATE episodes SET composedPath=?, composedSubtitledPath=?, composedDurationSec=?, updatedAt=? WHERE id=? AND projectId=?',
        ).run(
          p.composedPath ?? row.composedPath,
          p.composedSubtitledPath ?? row.composedSubtitledPath,
          p.composedDurationSec ?? row.composedDurationSec,
          Date.now(),
          p.episodeId,
          p.projectId,
        );
        return hydrateEpisode(getRow(p.projectId, p.episodeId));
      }
      case 'episodes.listAssetMeta': {
        workspace('workspace.project', { projectId: p.projectId });
        return db.prepare('SELECT * FROM episode_assets WHERE projectId=? ORDER BY updatedAt DESC').all(p.projectId) as AssetMetaRow[];
      }
      case 'episodes.saveAssetMeta': {
        workspace('workspace.project', { projectId: p.projectId });
        const now = Date.now();
        db.prepare(
          'INSERT INTO episode_assets (projectId, assetId, displayName, category, scaleHint, voiceWhitelist, notes, customRefId, previewDataUrl, updatedAt) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?) ' +
            'ON CONFLICT(projectId, assetId) DO UPDATE SET displayName=excluded.displayName, category=excluded.category, scaleHint=excluded.scaleHint, voiceWhitelist=excluded.voiceWhitelist, notes=excluded.notes, customRefId=COALESCE(excluded.customRefId, episode_assets.customRefId), previewDataUrl=COALESCE(excluded.previewDataUrl, episode_assets.previewDataUrl), updatedAt=excluded.updatedAt',
        ).run(
          p.projectId,
          p.assetId,
          p.displayName,
          p.category ?? '动物资产',
          p.scaleHint ?? '',
          p.voiceWhitelist ?? '',
          p.notes ?? '',
          p.customRefId ?? null,
          p.previewDataUrl ?? null,
          now,
        );
        return db.prepare('SELECT * FROM episode_assets WHERE projectId=? AND assetId=?').get(p.projectId, p.assetId);
      }
      case 'episodes.deleteAssetMeta': {
        workspace('workspace.project', { projectId: p.projectId });
        db.prepare('DELETE FROM episode_assets WHERE projectId=? AND assetId=?').run(p.projectId, p.assetId);
        return { deleted: true };
      }
      case 'episodes.listVoices': {
        workspace('workspace.project', { projectId: p.projectId });
        const rows = db
          .prepare('SELECT * FROM episode_voices WHERE projectId=? ORDER BY isDefault DESC, createdAt ASC')
          .all(p.projectId) as VoiceRow[];
        return rows.map((r) => ({ ...r, isDefault: r.isDefault === 1 }));
      }
      case 'episodes.getSeededVoiceKeys': {
        workspace('workspace.project', { projectId: p.projectId });
        return db.prepare('SELECT seedKey FROM episode_voice_seeds WHERE projectId=?').pluck().all(p.projectId) as string[];
      }
      case 'episodes.recordVoiceSeed': {
        workspace('workspace.project', { projectId: p.projectId });
        db.prepare('INSERT OR IGNORE INTO episode_voice_seeds (projectId, seedKey, voiceId, createdAt) VALUES (?, ?, ?, ?)').run(
          p.projectId,
          p.seedKey,
          p.voiceId,
          Date.now(),
        );
        return { recorded: true };
      }
      case 'episodes.saveVoice': {
        workspace('workspace.project', { projectId: p.projectId });
        const now = Date.now();
        return db
          .transaction(() => {
            const count = db.prepare('SELECT COUNT(*) FROM episode_voices WHERE projectId=?').pluck().get(p.projectId) as number;
            const makeDefault = p.setDefault === true || count === 0;
            if (makeDefault) {
              db.prepare('UPDATE episode_voices SET isDefault=0 WHERE projectId=?').run(p.projectId);
            }
            db.prepare(
              'INSERT INTO episode_voices (id, projectId, name, mime, bytes, durationSec, isDefault, notes, filePath, createdAt) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?) ' +
                'ON CONFLICT(projectId, id) DO UPDATE SET name=excluded.name, durationSec=COALESCE(excluded.durationSec, episode_voices.durationSec), isDefault=CASE WHEN excluded.isDefault=1 THEN 1 ELSE episode_voices.isDefault END, notes=excluded.notes, filePath=excluded.filePath',
            ).run(
              p.id,
              p.projectId,
              p.name,
              p.mime,
              p.bytes,
              p.durationSec ?? null,
              makeDefault ? 1 : 0,
              p.notes ?? '',
              p.filePath,
              now,
            );
            const saved = db.prepare('SELECT * FROM episode_voices WHERE projectId=? AND id=?').get(p.projectId, p.id) as VoiceRow;
            return { ...saved, isDefault: saved.isDefault === 1 };
          })
          .immediate();
      }
      case 'episodes.setDefaultVoice': {
        workspace('workspace.project', { projectId: p.projectId });
        return db
          .transaction(() => {
            db.prepare('UPDATE episode_voices SET isDefault=0 WHERE projectId=?').run(p.projectId);
            if (p.voiceId) {
              const info = db
                .prepare('UPDATE episode_voices SET isDefault=1 WHERE projectId=? AND id=?')
                .run(p.projectId, p.voiceId);
              if (info.changes === 0) throw new Error('VOICE_NOT_FOUND');
            }
            return execute('episodes.listVoices', { projectId: p.projectId });
          })
          .immediate();
      }
      case 'episodes.deleteVoice': {
        workspace('workspace.project', { projectId: p.projectId });
        db.prepare('DELETE FROM episode_voices WHERE projectId=? AND id=?').run(p.projectId, p.voiceId);
        return execute('episodes.listVoices', { projectId: p.projectId });
      }
      default:
        throw new Error('UNKNOWN_EPISODE_COMMAND:' + method);
    }
  }

  return execute;
}
