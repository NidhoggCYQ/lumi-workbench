import Database from 'better-sqlite3';
import { FISHING_PROJECT_ID } from '../../../../packages/contracts/src/project-library.js';
import { randomUUID } from 'node:crypto';
import path from 'node:path';
import { videoNameParts } from '../production/naming.js';
import type { DailyKey, DailyProgress } from '../../../../packages/contracts/src/daily.js';
import { GUGA_PROJECT_ID } from '../../../../packages/contracts/src/project-library.js';
import {
  accountColorOf,
  DEFAULT_PUBLISH_ACCOUNTS,
  type PublishAccount,
} from '../../../../packages/contracts/src/video-publishing.js';
import {
  VIDEO_GENERATION_MODELS,
  VIDEO_REQUOTE_MESSAGE,
  VIDEO_SPEC_LOCKED,
} from '../../../../packages/contracts/src/video-settings.js';
import { videoModel } from '../../../../packages/providers/src/video/catalog.js';

type Params = Record<string, any>;

/**
 * Real video production ledger: quotes shown in the chat, user confirmations, and one job per
 * confirmed quote item. Runs only inside the exclusive DB worker.
 *
 * Job states:
 *   APPROVED  → SENDING (committed before the HTTP create call)
 *   SENDING   → ACCEPTED (platform task id known) | REJECTED (platform definitely refused) | UNKNOWN
 *   ACCEPTED  → RUNNING → SUCCEEDED | FAILED | CANCELLED | EXPIRED
 *   SUCCEEDED → SAVED (file downloaded, verified and stored)
 * UNKNOWN is terminal for automation: it may already be charged and is never resent.
 * On worker start, any SENDING job becomes UNKNOWN (the process died mid-request).
 */
export function productionCommands(db: Database.Database, workspace: ReturnType<typeof import('./workspace.js').workspaceCommands>) {
  let updateHold = false;
  db.exec(`
    CREATE TABLE IF NOT EXISTS video_settings (
      id INTEGER PRIMARY KEY CHECK (id = 1),
      json TEXT NOT NULL,
      updatedAt INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS video_quotes (
      id TEXT PRIMARY KEY,
      projectId TEXT NOT NULL,
      chatId TEXT NOT NULL,
      assistantId TEXT NOT NULL,
      modelId TEXT NOT NULL,
      channel TEXT NOT NULL,
      resolution TEXT NOT NULL,
      itemsJson TEXT NOT NULL,
      totalFen INTEGER NOT NULL,
      priceVersion TEXT NOT NULL,
      status TEXT NOT NULL,
      createdAt INTEGER NOT NULL,
      expiresAt INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS video_quotes_by_chat ON video_quotes(chatId, createdAt);
    CREATE TABLE IF NOT EXISTS video_confirmations (
      id TEXT PRIMARY KEY,
      quoteId TEXT NOT NULL REFERENCES video_quotes(id),
      userMessageId TEXT NOT NULL,
      userText TEXT NOT NULL,
      itemNumbers TEXT NOT NULL,
      amountFen INTEGER NOT NULL,
      source TEXT NOT NULL,
      createdAt INTEGER NOT NULL,
      UNIQUE (quoteId, userMessageId)
    );
    CREATE TABLE IF NOT EXISTS video_jobs (
      id TEXT PRIMARY KEY,
      quoteId TEXT NOT NULL REFERENCES video_quotes(id),
      itemNo INTEGER NOT NULL,
      confirmationId TEXT NOT NULL REFERENCES video_confirmations(id),
      projectId TEXT NOT NULL,
      chatId TEXT NOT NULL,
      title TEXT NOT NULL,
      category TEXT NOT NULL,
      prompt TEXT NOT NULL,
      modelId TEXT NOT NULL,
      channel TEXT NOT NULL,
      upstreamModel TEXT NOT NULL,
      resolution TEXT NOT NULL,
      ratio TEXT NOT NULL,
      durationSeconds INTEGER NOT NULL,
      refsJson TEXT NOT NULL,
      amountFen INTEGER NOT NULL,
      state TEXT NOT NULL,
      taskId TEXT,
      errorCode TEXT,
      errorMessage TEXT,
      videoUrl TEXT,
      usageJson TEXT,
      filePath TEXT,
      sha256 TEXT,
      bytes INTEGER,
      groupKey TEXT,
      sequenceNo INTEGER,
      createdAt INTEGER NOT NULL,
      updatedAt INTEGER NOT NULL,
      nextPollAt INTEGER NOT NULL DEFAULT 0,
      UNIQUE (quoteId, itemNo)
    );
    CREATE INDEX IF NOT EXISTS video_jobs_by_state ON video_jobs(state);
    CREATE INDEX IF NOT EXISTS video_jobs_by_chat ON video_jobs(chatId, createdAt);
    CREATE INDEX IF NOT EXISTS video_jobs_by_task ON video_jobs(taskId) WHERE taskId IS NOT NULL;
    CREATE TABLE IF NOT EXISTS video_job_actions (
      id TEXT PRIMARY KEY,
      jobId TEXT NOT NULL REFERENCES video_jobs(id),
      action TEXT NOT NULL,
      detail TEXT NOT NULL,
      createdAt INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS video_review_moves (
      jobId TEXT PRIMARY KEY REFERENCES video_jobs(id),
      phase TEXT NOT NULL,
      data TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS video_publish_accounts (
      id INTEGER PRIMARY KEY CHECK (id = 1),
      json TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS mcp_sessions (
      sessionKey TEXT PRIMARY KEY,
      client TEXT NOT NULL,
      projectId TEXT NOT NULL,
      chatId TEXT NOT NULL,
      createdAt INTEGER NOT NULL
    );
  `);
  const columns = new Set((db.prepare('PRAGMA table_info(video_jobs)').all() as { name: string }[]).map(({ name }) => name));
  if (!columns.has('qcState')) db.exec("ALTER TABLE video_jobs ADD COLUMN qcState TEXT NOT NULL DEFAULT 'PENDING'");
  if (!columns.has('qcJson')) db.exec('ALTER TABLE video_jobs ADD COLUMN qcJson TEXT');
  if (!columns.has('publishTitle')) db.exec('ALTER TABLE video_jobs ADD COLUMN publishTitle TEXT');
  if (!columns.has('publishTitleSource')) db.exec('ALTER TABLE video_jobs ADD COLUMN publishTitleSource TEXT');
  if (!columns.has('coverSecond')) db.exec('ALTER TABLE video_jobs ADD COLUMN coverSecond REAL');
  if (!columns.has('coverState')) db.exec('ALTER TABLE video_jobs ADD COLUMN coverState TEXT');
  if (!columns.has('coverPath')) db.exec('ALTER TABLE video_jobs ADD COLUMN coverPath TEXT');
  if (!columns.has('reviewStatus')) db.exec('ALTER TABLE video_jobs ADD COLUMN reviewStatus TEXT');
  if (!columns.has('reviewAccount')) db.exec('ALTER TABLE video_jobs ADD COLUMN reviewAccount TEXT');
  if (!columns.has('reviewBasePath')) db.exec('ALTER TABLE video_jobs ADD COLUMN reviewBasePath TEXT');
  if (!columns.has('plannedFilePath')) db.exec('ALTER TABLE video_jobs ADD COLUMN plannedFilePath TEXT');
  if (!columns.has('batchDate')) db.exec('ALTER TABLE video_jobs ADD COLUMN batchDate TEXT');
  if (!columns.has('batchNo')) db.exec('ALTER TABLE video_jobs ADD COLUMN batchNo INTEGER');
  if (!columns.has('audiosJson')) db.exec("ALTER TABLE video_jobs ADD COLUMN audiosJson TEXT NOT NULL DEFAULT '[]'");
  const quoteColumns = new Set((db.prepare('PRAGMA table_info(video_quotes)').all() as { name: string }[]).map(({ name }) => name));
  if (!quoteColumns.has('canvasNodeId')) db.exec('ALTER TABLE video_quotes ADD COLUMN canvasNodeId TEXT');
  if (!quoteColumns.has('batchDate')) db.exec('ALTER TABLE video_quotes ADD COLUMN batchDate TEXT');
  if (!quoteColumns.has('batchNo')) db.exec('ALTER TABLE video_quotes ADD COLUMN batchNo INTEGER');
  // A previous process may have died between committing SENDING and recording the outcome.
  db.prepare("UPDATE video_jobs SET state = 'UNKNOWN', errorCode = 'PROCESS_INTERRUPTED', updatedAt = ? WHERE state = 'SENDING'").run(
    Date.now(),
  );

  const allowedSpecs = VIDEO_GENERATION_MODELS.map((entry) => ({
    modelId: entry.modelId,
    channel: entry.channel,
    resolution: entry.resolution,
    upstreamModel: videoModel(entry.modelId).upstreamModel,
  }));
  const isAllowedSpec = (modelId: unknown, channel: unknown, resolution: unknown, upstream?: unknown) =>
    allowedSpecs.some(
      (spec) =>
        spec.modelId === modelId &&
        spec.channel === channel &&
        spec.resolution === resolution &&
        (upstream === undefined || spec.upstreamModel === upstream),
    );
  // APPROVED jobs have never been sent. Leave SENDING (now UNKNOWN) and platform tasks untouched.
  const approvedJobs = db
    .prepare("SELECT id, modelId, channel, resolution, upstreamModel FROM video_jobs WHERE state = 'APPROVED'")
    .all() as { id: string; modelId: string; channel: string; resolution: string; upstreamModel: string }[];
  const voidUnsent = db.prepare(
    "UPDATE video_jobs SET state = 'VOID_NOT_CREATED', errorCode = ?, errorMessage = ?, nextPollAt = 0, updatedAt = ? WHERE id = ?",
  );
  const voidTime = Date.now();
  for (const row of approvedJobs) {
    if (!isAllowedSpec(row.modelId, row.channel, row.resolution, row.upstreamModel)) {
      voidUnsent.run(VIDEO_SPEC_LOCKED, VIDEO_REQUOTE_MESSAGE, voidTime, row.id);
    }
  }

  const job = (id: string) => {
    const row = db.prepare('SELECT * FROM video_jobs WHERE id = ?').get(id) as Params | undefined;
    if (!row) throw new Error('VIDEO_JOB_NOT_FOUND');
    return row;
  };
  type ClosedDraft = { itemNo: number; replacementQuoteId: string | null; replacementItemNo: number | null };
  const draftClosures = (quoteId: string) =>
    db
      .prepare('SELECT itemNo,replacementQuoteId,replacementItemNo FROM video_quote_closed_drafts WHERE quoteId=?')
      .all(quoteId) as ClosedDraft[];
  const jobNumbers = (quoteId: string) => db.prepare('SELECT itemNo FROM video_jobs WHERE quoteId=?').pluck().all(quoteId) as number[];
  const quote = (id: string) => {
    const row = db.prepare('SELECT * FROM video_quotes WHERE id = ?').get(id) as Params | undefined;
    if (!row) throw new Error('VIDEO_QUOTE_NOT_FOUND');
    const { expiresAt: _legacyExpiry, ...fields } = row;
    const items = JSON.parse(row.itemsJson) as Params[];
    const closedItems = draftClosures(id);
    const unavailable = new Set([...jobNumbers(id), ...closedItems.map(({ itemNo }) => itemNo)]);
    const pendingItemNumbers = items.map(({ no }) => no as number).filter((no) => !unavailable.has(no));
    return { ...fields, items, closedItems, pendingItemNumbers } as Params;
  };
  db.exec(`
    CREATE TABLE IF NOT EXISTS video_quote_closed_drafts (
      quoteId TEXT NOT NULL REFERENCES video_quotes(id),
      itemNo INTEGER NOT NULL,
      closedAt INTEGER NOT NULL,
      replacementQuoteId TEXT REFERENCES video_quotes(id),
      replacementItemNo INTEGER,
      PRIMARY KEY (quoteId, itemNo)
    );
    CREATE TABLE IF NOT EXISTS video_daily_controls (
      quoteId TEXT NOT NULL REFERENCES video_quotes(id),
      itemNo INTEGER NOT NULL,
      title TEXT,
      progress TEXT,
      account TEXT,
      revision INTEGER NOT NULL,
      PRIMARY KEY (quoteId, itemNo)
    );
    CREATE TABLE IF NOT EXISTS video_daily_derivatives (
      jobId TEXT NOT NULL REFERENCES video_jobs(id), kind TEXT NOT NULL, filePath TEXT NOT NULL,
      sha256 TEXT NOT NULL, bytes INTEGER NOT NULL,
      PRIMARY KEY (jobId, kind)
    );
  `);
  type Controls = { title: string | null; progress: DailyProgress | null; account: string | null; revision: number };
  const controls = (quoteId: string, itemNo: number) =>
    db.prepare('SELECT title,progress,account,revision FROM video_daily_controls WHERE quoteId=? AND itemNo=?').get(quoteId, itemNo) as
      Controls | undefined;
  function refreshQuoteStatus(quoteId: string) {
    const q = quote(quoteId);
    const status = q.pendingItemNumbers.length ? 'OPEN' : q.closedItems.length ? 'CLOSED' : 'CONFIRMED';
    db.prepare('UPDATE video_quotes SET status=? WHERE id=?').run(status, quoteId);
  }
  function closeDraft(row: DailyKey, now: number, replacement?: DailyKey) {
    db.prepare('INSERT INTO video_quote_closed_drafts VALUES(?,?,?,?,?)').run(
      row.quoteId,
      row.itemNo,
      now,
      replacement?.quoteId ?? null,
      replacement?.itemNo ?? null,
    );
  }
  function pendingDrafts(projectId: string, chatId: string, canvasNodeId: string | null) {
    const candidates = db
      .prepare(
        "SELECT id FROM video_quotes WHERE projectId=? AND chatId=? AND canvasNodeId IS ? AND status='OPEN' ORDER BY createdAt DESC,rowid DESC",
      )
      .pluck()
      .all(projectId, chatId, canvasNodeId) as string[];
    return candidates.flatMap((quoteId) => {
      const q = quote(quoteId);
      return q.items
        .filter((item: Params) => q.pendingItemNumbers.includes(item.no))
        .map((item: Params) => ({ quoteId, itemNo: item.no as number, item }));
    }) as (DailyKey & { item: Params })[];
  }
  function dailyItem(projectId: string, quoteId: string, itemNo: number) {
    const q = quote(quoteId);
    const item = q.items.find((entry: Params) => entry.no === itemNo);
    if (q.projectId !== projectId || !item) throw new Error('DAILY_ROW_NOT_IN_PROJECT');
    if (q.closedItems.some((entry: ClosedDraft) => entry.itemNo === itemNo)) throw new Error('DAILY_DRAFT_CLOSED');
    const job = db.prepare('SELECT * FROM video_jobs WHERE quoteId=? AND itemNo=?').get(quoteId, itemNo) as Params | undefined;
    const derivatives = job
      ? (db
          .prepare("SELECT kind, filePath FROM video_daily_derivatives WHERE jobId=? ORDER BY CASE kind WHEN '剪辑' THEN 0 ELSE 1 END, kind")
          .all(job.id) as { kind: string; filePath: string }[])
      : [];
    return { q, item, job, control: controls(quoteId, itemNo), derivatives };
  }
  function dailyProgress(job: Params | undefined, effectiveAccount?: string | null): DailyProgress {
    if (!job) return 'pending';
    if (job.reviewStatus === 'DISCARDED') return 'discarded';
    if (['FAILED', 'REJECTED', 'CANCELLED', 'EXPIRED', 'VOID_NOT_CREATED'].includes(job.state)) return 'failed';
    const activeAccount = effectiveAccount === undefined ? job.reviewAccount : effectiveAccount;
    if (job.reviewStatus === 'APPROVED' && activeAccount) return 'published';
    if (['SAVED', 'SUCCEEDED'].includes(job.state)) return 'succeeded';
    return 'pending';
  }
  const getSettings = () => {
    const row = db.prepare('SELECT json FROM video_settings WHERE id = 1').get() as { json: string } | undefined;
    return row ? JSON.parse(row.json) : {};
  };
  const transition = (id: string, from: string[], set: Params) => {
    const current = job(id);
    if (!from.includes(current.state)) throw new Error('VIDEO_JOB_STATE_CONFLICT');
    const fields = Object.keys(set);
    db.prepare(`UPDATE video_jobs SET ${fields.map((f) => f + ' = ?').join(', ')}, updatedAt = ? WHERE id = ?`).run(
      ...fields.map((f) => set[f]),
      Date.now(),
      id,
    );
    return job(id);
  };
  const recordAction = (jobId: string, action: string, detail: Record<string, unknown>) => {
    db.prepare('INSERT INTO video_job_actions (id, jobId, action, detail, createdAt) VALUES (?, ?, ?, ?, ?)').run(
      randomUUID(),
      jobId,
      action,
      JSON.stringify(detail),
      Date.now(),
    );
  };
  const unknownJob = (jobId: string) => {
    const current = job(jobId);
    if (current.state !== 'UNKNOWN') throw new Error('VIDEO_JOB_STATE_CONFLICT');
    return current;
  };
  const attachable = (jobId: string, taskId: string) => {
    const current = unknownJob(jobId);
    if (db.prepare('SELECT 1 FROM video_jobs WHERE taskId = ? AND id <> ?').get(taskId, jobId)) {
      throw new Error('VIDEO_TASK_ID_IN_USE');
    }
    return current;
  };
  const observe = (jobId: string, status: Params, pollDelayMs: number) => {
    const current = job(jobId);
    if (!['ACCEPTED', 'RUNNING'].includes(current.state)) return current;
    const next = {
      queued: 'ACCEPTED',
      running: 'RUNNING',
      succeeded: 'SUCCEEDED',
      failed: 'FAILED',
      cancelled: 'CANCELLED',
      expired: 'EXPIRED',
    }[status.state as string];
    const set: Params = { nextPollAt: next === 'SUCCEEDED' ? 0 : Date.now() + pollDelayMs };
    if (next) set.state = next;
    if (status.videoUrl) set.videoUrl = status.videoUrl;
    if (status.usage) set.usageJson = JSON.stringify(status.usage);
    if (status.errorCode || status.errorMessage) {
      set.errorCode = status.errorCode ?? null;
      set.errorMessage = status.errorMessage ?? null;
    }
    return transition(jobId, ['ACCEPTED', 'RUNNING'], set);
  };

  return function execute(method: string, p: Params): unknown {
    switch (method) {
      case 'video.getSettings':
        return getSettings();
      case 'video.saveSettings':
        db.prepare(
          'INSERT INTO video_settings (id, json, updatedAt) VALUES (1, ?, ?) ON CONFLICT(id) DO UPDATE SET json = excluded.json, updatedAt = excluded.updatedAt',
        ).run(JSON.stringify(p.settings ?? {}), Date.now());
        return p.settings ?? {};

      case 'video.createQuote':
        if (!isAllowedSpec(p.modelId, p.channel, p.resolution)) throw new Error(VIDEO_SPEC_LOCKED);
        return db
          .transaction(() => {
            const id = 'Q-' + randomUUID().slice(0, 8).toUpperCase();
            const drafts = pendingDrafts(p.projectId, p.chatId, p.canvasNodeId ?? null);
            const matched = new Set<string>();
            const automaticNames = new Set<string>();
            const revisions = (p.items as Params[]).map(({ replaces, newVideo, ...item }) => {
              let previous: typeof drafts = [];
              if (replaces) {
                previous = drafts.filter((draft) => draft.quoteId === replaces.quoteId && draft.itemNo === replaces.itemNo);
                if (!previous.length) throw new Error('VIDEO_QUOTE_REPLACEMENT_NOT_PENDING');
              } else if (!newVideo) {
                const name = JSON.stringify([item.storyId, item.title]);
                if (automaticNames.has(name)) throw new Error('VIDEO_QUOTE_DUPLICATE_ITEM');
                automaticNames.add(name);
                previous = drafts.filter((draft) => draft.item.storyId === item.storyId && draft.item.title === item.title);
                if (previous.length > 1 && previous.some((draft) => draft.item.independent)) {
                  throw new Error('VIDEO_QUOTE_REPLACEMENT_AMBIGUOUS');
                }
              }

              for (const draft of previous) {
                const key = draft.quoteId + ':' + draft.itemNo;
                if (matched.has(key)) throw new Error('VIDEO_QUOTE_DUPLICATE_REPLACEMENT');
                matched.add(key);
              }
              const latest = previous[0];
              const videoId = latest ? (latest.item.videoId ?? latest.quoteId + ':' + latest.itemNo) : randomUUID();
              const independent = !!newVideo || latest?.item.independent === true;
              const publishTitle = item.publishTitle ?? latest?.item.publishTitle;
              return { item: { ...item, ...(publishTitle ? { publishTitle } : {}), videoId, independent } as Params, previous };
            });
            // Legacy databases require an expiresAt column, but video quotes have no deadline.
            db.prepare(
              'INSERT INTO video_quotes (id, projectId, chatId, assistantId, modelId, channel, resolution, itemsJson, totalFen, priceVersion, status, createdAt, expiresAt, canvasNodeId, batchDate, batchNo) ' +
                "VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'OPEN', ?, 0, ?, ?, ?)",
            ).run(
              id,
              p.projectId,
              p.chatId,
              p.assistantId,
              p.modelId,
              p.channel,
              p.resolution,
              JSON.stringify(revisions.map(({ item }) => item)),
              p.totalFen,
              p.priceVersion,
              p.now,
              p.canvasNodeId ?? null,
              p.batchDate ?? null,
              p.batchNo ?? null,
            );
            const previousQuotes = new Set<string>();
            for (const { item, previous } of revisions) {
              const latest = previous[0];
              if (!latest) continue;
              const control = controls(latest.quoteId, latest.itemNo);
              if (control) {
                db.prepare('INSERT INTO video_daily_controls VALUES(?,?,?,?,?,?)').run(
                  id,
                  item.no,
                  control.title,
                  control.progress,
                  control.account,
                  control.revision,
                );
              }
              for (const draft of previous) {
                closeDraft(draft, p.now, { quoteId: id, itemNo: item.no });
                previousQuotes.add(draft.quoteId);
              }
            }
            for (const quoteId of previousQuotes) refreshQuoteStatus(quoteId);
            return quote(id);
          })
          .immediate();
      case 'video.canvasResults':
        return db
          .prepare(
            `
          SELECT j.id, j.title, q.canvasNodeId
          FROM video_jobs j JOIN video_quotes q ON q.id = j.quoteId
          WHERE j.projectId = ? AND j.state = 'SAVED' AND q.canvasNodeId IS NOT NULL
            AND (j.reviewStatus IS NULL OR j.reviewStatus <> 'DISCARDED')
          ORDER BY j.createdAt LIMIT 500
        `,
          )
          .all(p.projectId);
      case 'video.getQuote':
        return quote(String(p.quoteId));
      case 'video.listQuotes':
        return (db.prepare('SELECT id FROM video_quotes WHERE chatId = ? ORDER BY createdAt, rowid').all(p.chatId) as { id: string }[]).map(
          (row) => ({
            ...quote(row.id),
            jobs: db.prepare('SELECT * FROM video_jobs WHERE quoteId = ? ORDER BY itemNo').all(row.id),
            confirmations: db.prepare('SELECT * FROM video_confirmations WHERE quoteId = ? ORDER BY createdAt').all(row.id),
          }),
        );

      case 'video.confirm':
        // One transaction: confirmation + one job per selected item. UNIQUE(quoteId, itemNo)
        // makes a second confirmation of the same item impossible.
        return db
          .transaction(() => {
            if (updateHold) throw new Error('VIDEO_UPDATE_IN_PROGRESS');
            const q = quote(String(p.quoteId));
            if (q.chatId !== p.chatId || q.projectId !== p.projectId) throw new Error('VIDEO_QUOTE_NOT_IN_CHAT');
            if (!isAllowedSpec(q.modelId, q.channel, q.resolution, p.upstreamModel)) {
              throw new Error(VIDEO_SPEC_LOCKED);
            }
            const numbers: number[] = p.itemNumbers;
            if (!numbers.length || q.closedItems.some((item: ClosedDraft) => numbers.includes(item.itemNo))) {
              throw new Error('VIDEO_QUOTE_DRAFT_CLOSED');
            }
            if (q.projectId === FISHING_PROJECT_ID) {
              for (const no of numbers) {
                const row = db
                  .prepare(
                    'SELECT l.shotId, e.shotsJson FROM fishing_episode_quotes l LEFT JOIN episodes e ON l.episodeId=e.id AND e.projectId=? WHERE l.quoteId=? AND l.itemNo=?',
                  )
                  .get(q.projectId, q.id, no) as { shotId: string; shotsJson: string | null } | undefined;
                if (!row && String(q.assistantId).startsWith('episodes-')) {
                  throw new Error('该报价未能关联到钓鱼分集，请重新核对镜头并报价。');
                }
                if (
                  row &&
                  !JSON.parse(row.shotsJson ?? '[]').some((s: Params) => s.id === row.shotId && s.quoteId === q.id && s.quoteItemNo === no)
                ) {
                  throw new Error('该钓鱼分集已更新或删除，请重新核对镜头并报价。');
                }
              }
            }
            const taken = db
              .prepare(`SELECT itemNo FROM video_jobs WHERE quoteId = ? AND itemNo IN (${numbers.map(() => '?').join(',')})`)
              .all(q.id, ...numbers) as { itemNo: number }[];
            if (taken.length) throw new Error('VIDEO_ITEM_ALREADY_CONFIRMED');
            const items = numbers.map((n) => {
              const item = q.items.find((it: Params) => it.no === n);
              if (!item) throw new Error('VIDEO_QUOTE_ITEM_NOT_FOUND');
              return item;
            });
            const amountFen = items.reduce((sum: number, it: Params) => sum + it.amountFen, 0);
            if (amountFen !== p.expectedAmountFen) throw new Error('VIDEO_CONFIRM_AMOUNT_MISMATCH');
            const { dailyLimitFen } = getSettings();
            if (dailyLimitFen !== undefined) {
              const start = new Date(p.now);
              start.setHours(0, 0, 0, 0);
              const spent = db
                .prepare("SELECT COALESCE(SUM(amountFen), 0) FROM video_jobs WHERE createdAt >= ? AND state <> 'VOID_NOT_CREATED'")
                .pluck()
                .get(start.getTime()) as number;
              if (spent + amountFen > dailyLimitFen) throw new Error('VIDEO_DAILY_LIMIT_EXCEEDED');
            }
            const confirmationId = randomUUID();
            db.prepare(
              'INSERT INTO video_confirmations (id, quoteId, userMessageId, userText, itemNumbers, amountFen, source, createdAt) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
            ).run(confirmationId, q.id, p.userMessageId, p.userText, JSON.stringify(numbers), amountFen, p.source, p.now);
            const insert = db.prepare(
              'INSERT INTO video_jobs (id, quoteId, itemNo, confirmationId, projectId, chatId, title, category, prompt, modelId, channel, upstreamModel, resolution, ratio, durationSeconds, refsJson, audiosJson, amountFen, state, createdAt, updatedAt, batchDate, batchNo) ' +
                "VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'APPROVED', ?, ?, ?, ?)",
            );
            for (const it of items) {
              insert.run(
                randomUUID(),
                q.id,
                it.no,
                confirmationId,
                q.projectId,
                q.chatId,
                it.title,
                it.category,
                it.prompt,
                q.modelId,
                q.channel,
                p.upstreamModel,
                q.resolution,
                it.ratio,
                it.durationSeconds,
                JSON.stringify(it.refs),
                JSON.stringify(it.audios ?? []),
                it.amountFen,
                p.now,
                p.now,
                q.batchDate ?? null,
                q.batchNo ?? null,
              );
              const userTitle = controls(q.id, it.no)?.title;
              if (userTitle !== null && userTitle !== undefined) {
                if (userTitle) {
                  db.prepare("UPDATE video_jobs SET publishTitle=?,publishTitleSource='user' WHERE quoteId=? AND itemNo=?").run(
                    userTitle,
                    q.id,
                    it.no,
                  );
                }
              } else if (typeof it.publishTitle === 'string' && it.publishTitle.trim()) {
                db.prepare("UPDATE video_jobs SET publishTitle=?,publishTitleSource='ai' WHERE quoteId=? AND itemNo=?").run(
                  it.publishTitle.trim(),
                  q.id,
                  it.no,
                );
              }
            }
            refreshQuoteStatus(q.id);
            return {
              confirmationId,
              amountFen,
              jobs: db.prepare('SELECT * FROM video_jobs WHERE confirmationId = ? ORDER BY itemNo').all(confirmationId),
            };
          })
          .immediate();

      case 'video.mcpProject': {
        const existing = db.prepare('SELECT projectId FROM mcp_sessions WHERE sessionKey = ?').get(p.sessionKey) as
          { projectId: string } | undefined;
        const { projects } = workspace('workspace.summary', {}) as { projects: { id: string; name: string }[] };
        const requested = p.project === '我的创作项目' ? GUGA_PROJECT_ID : p.project;
        const target = requested
          ? projects.find((project) => project.id === requested || project.name === requested)
          : existing
            ? projects.find((project) => project.id === existing.projectId)
            : projects[0];
        if (!target) throw new Error('PROJECT_NOT_FOUND');
        return target;
      }
      case 'video.openMcpSession':
        return db
          .transaction(() => {
            const existing = db.prepare('SELECT projectId, chatId FROM mcp_sessions WHERE sessionKey = ?').get(p.sessionKey) as
              { projectId: string; chatId: string } | undefined;
            const target = execute('video.mcpProject', p) as { id: string };
            if (existing) {
              if (existing.projectId !== target.id) throw new Error('MCP_SESSION_PROJECT_CHANGED');
              return existing;
            }
            const chat = workspace('workspace.newChat', { projectId: target.id, title: p.client + ' · 外部 AI' }) as { id: string };
            db.prepare('INSERT INTO mcp_sessions (sessionKey, client, projectId, chatId, createdAt) VALUES (?, ?, ?, ?, ?)').run(
              p.sessionKey,
              p.client,
              target.id,
              chat.id,
              Date.now(),
            );
            return { projectId: target.id, chatId: chat.id };
          })
          .immediate();
      case 'video.jobsByState':
        return db
          .prepare(`SELECT * FROM video_jobs WHERE state IN (${(p.states as string[]).map(() => '?').join(',')}) ORDER BY createdAt`)
          .all(...p.states);
      case 'video.activeCount':
        return db
          .prepare("SELECT COUNT(*) FROM video_jobs WHERE state IN ('APPROVED','SENDING','ACCEPTED','RUNNING','SUCCEEDED')")
          .pluck()
          .get();
      case 'video.updateHold':
        if (typeof p.enabled === 'boolean') updateHold = p.enabled;
        return updateHold;
      case 'video.updateActive':
        return db.prepare("SELECT COUNT(*) FROM video_jobs WHERE state IN ('SENDING','ACCEPTED','RUNNING','SUCCEEDED')").pluck().get();
      case 'video.updateBackup': {
        if (!updateHold) throw new Error('UPDATE_HOLD_REQUIRED');
        const active = db.prepare("SELECT 1 FROM video_jobs WHERE state IN ('SENDING','ACCEPTED','RUNNING','SUCCEEDED') LIMIT 1").get();
        if (active) throw new Error('UPDATE_JOBS_IN_PROGRESS');
        db.prepare('VACUUM INTO ?').run(p.file);
        const backup = new Database(p.file, { readonly: true, fileMustExist: true });
        try {
          if (backup.pragma('integrity_check', { simple: true }) !== 'ok') throw new Error('UPDATE_BACKUP_INVALID');
        } finally {
          backup.close();
        }
        return { file: p.file };
      }
      case 'video.listJobs':
        return db
          .prepare('SELECT * FROM video_jobs WHERE (? IS NULL OR projectId = ?) ORDER BY createdAt DESC LIMIT 500')
          .all(p.projectId ?? null, p.projectId ?? null);
      case 'video.billingSummary': {
        const sinceDay = typeof p.sinceDay === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(p.sinceDay) ? p.sinceDay : null;
        const todayDay =
          typeof p.todayDay === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(p.todayDay)
            ? p.todayDay
            : new Date(Date.now() + 8 * 3600 * 1000).toISOString().slice(0, 10);
        const rows = db
          .prepare(
            "SELECT state, amountFen, durationSeconds, modelId, category, reviewStatus, COALESCE(batchDate, date(createdAt / 1000, 'unixepoch', '+8 hours')) AS day " +
              'FROM video_jobs WHERE (? IS NULL OR projectId = ?)',
          )
          .all(p.projectId ?? null, p.projectId ?? null) as {
          state: string;
          amountFen: number;
          durationSeconds: number;
          modelId: string;
          category: string | null;
          reviewStatus: string | null;
          day: string;
        }[];
        const isGenerated = (state: string) => state === 'SAVED' || state === 'SUCCEEDED';
        const isFailed = (state: string) =>
          state === 'FAILED' || state === 'REJECTED' || state === 'VOID_NOT_CREATED' || state === 'CANCELLED' || state === 'EXPIRED';
        const isInProgress = (state: string) => state === 'APPROVED' || state === 'SENDING' || state === 'ACCEPTED' || state === 'RUNNING';

        const today = {
          day: todayDay,
          generatedCount: 0,
          generatedFen: 0,
          durationSeconds: 0,
          failedCount: 0,
          failedFen: 0,
        };
        const totals = {
          generatedCount: 0,
          generatedFen: 0,
          durationSeconds: 0,
          failedCount: 0,
          failedFen: 0,
          inProgressCount: 0,
          unknownCount: 0,
          unknownFen: 0,
          approvedCount: 0,
          approvedFen: 0,
          discardedCount: 0,
          discardedFen: 0,
        };
        const dayMap = new Map<
          string,
          {
            day: string;
            generatedCount: number;
            generatedFen: number;
            durationSeconds: number;
            failedCount: number;
            failedFen: number;
            approvedCount: number;
            discardedCount: number;
          }
        >();
        const catMap = new Map<
          string,
          { category: string; generatedCount: number; generatedFen: number; durationSeconds: number; discardedCount: number }
        >();
        const modelMap = new Map<string, { modelId: string; generatedCount: number; generatedFen: number; durationSeconds: number }>();

        for (const r of rows) {
          const day = r.day || todayDay;
          const fen = Number(r.amountFen || 0);
          const sec = Number(r.durationSeconds || 0);
          if (day === todayDay) {
            if (isGenerated(r.state)) {
              today.generatedCount += 1;
              today.generatedFen += fen;
              today.durationSeconds += sec;
            } else if (isFailed(r.state)) {
              today.failedCount += 1;
              today.failedFen += fen;
            }
          }
          if (sinceDay && day < sinceDay) continue;

          const d =
            dayMap.get(day) ??
            (() => {
              const item = {
                day,
                generatedCount: 0,
                generatedFen: 0,
                durationSeconds: 0,
                failedCount: 0,
                failedFen: 0,
                approvedCount: 0,
                discardedCount: 0,
              };
              dayMap.set(day, item);
              return item;
            })();

          if (isGenerated(r.state)) {
            totals.generatedCount += 1;
            totals.generatedFen += fen;
            totals.durationSeconds += sec;
            d.generatedCount += 1;
            d.generatedFen += fen;
            d.durationSeconds += sec;
            if (r.reviewStatus === 'APPROVED') {
              totals.approvedCount += 1;
              totals.approvedFen += fen;
              d.approvedCount += 1;
            } else if (r.reviewStatus === 'DISCARDED') {
              totals.discardedCount += 1;
              totals.discardedFen += fen;
              d.discardedCount += 1;
            }
            const catKey = (r.category || '未分类').trim() || '未分类';
            const c = catMap.get(catKey) ?? { category: catKey, generatedCount: 0, generatedFen: 0, durationSeconds: 0, discardedCount: 0 };
            c.generatedCount += 1;
            c.generatedFen += fen;
            c.durationSeconds += sec;
            if (r.reviewStatus === 'DISCARDED') c.discardedCount += 1;
            catMap.set(catKey, c);

            const mKey = r.modelId || 'unknown';
            const m = modelMap.get(mKey) ?? { modelId: mKey, generatedCount: 0, generatedFen: 0, durationSeconds: 0 };
            m.generatedCount += 1;
            m.generatedFen += fen;
            m.durationSeconds += sec;
            modelMap.set(mKey, m);
          } else if (isFailed(r.state)) {
            totals.failedCount += 1;
            totals.failedFen += fen;
            d.failedCount += 1;
            d.failedFen += fen;
          } else if (r.state === 'UNKNOWN') {
            totals.unknownCount += 1;
            totals.unknownFen += fen;
          } else if (isInProgress(r.state)) {
            totals.inProgressCount += 1;
          }
        }

        return {
          today,
          totals,
          daily: [...dayMap.values()].sort((a, b) => a.day.localeCompare(b.day)),
          byCategory: [...catMap.values()].sort((a, b) => b.generatedFen - a.generatedFen),
          byModel: [...modelMap.values()].sort((a, b) => b.generatedFen - a.generatedFen),
        };
      }
      case 'video.usedBatchNumbers': {
        const rows = p.modelId
          ? (db
              .prepare(
                "SELECT DISTINCT COALESCE(batchNo, 1) AS batchNo FROM video_jobs " +
                  "WHERE projectId = ? AND modelId = ? AND state <> 'VOID_NOT_CREATED' " +
                  'AND (batchDate = ? OR (batchDate IS NULL AND createdAt >= ? AND createdAt < ?))',
              )
              .all(p.projectId, p.modelId, p.batchDate, p.dayStart, p.dayEnd) as { batchNo: number }[])
          : (db
              .prepare(
                "SELECT DISTINCT COALESCE(batchNo, 1) AS batchNo FROM video_jobs " +
                  "WHERE projectId = ? AND channel = ? AND state <> 'VOID_NOT_CREATED' " +
                  'AND (batchDate = ? OR (batchDate IS NULL AND createdAt >= ? AND createdAt < ?))',
              )
              .all(p.projectId, p.channel, p.batchDate, p.dayStart, p.dayEnd) as { batchNo: number }[]);
        return rows.map((r) => r.batchNo);
      }
      case 'video.dailyRows': {
        workspace('workspace.project', { projectId: p.projectId });
        const quotes = db
          .prepare('SELECT * FROM video_quotes WHERE projectId=? ORDER BY createdAt DESC,rowid DESC')
          .all(p.projectId) as Params[];
        const jobs = new Map(
          (db.prepare('SELECT * FROM video_jobs WHERE projectId=?').all(p.projectId) as Params[]).map((job) => [
            job.quoteId + ':' + job.itemNo,
            job,
          ]),
        );
        const paths = db
          .prepare("SELECT filePath FROM video_daily_derivatives WHERE jobId=? ORDER BY CASE kind WHEN '剪辑' THEN 0 ELSE 1 END, kind")
          .pluck();
        return {
          rows: quotes.flatMap((q) => {
            const closed = new Set(draftClosures(q.id).map(({ itemNo }) => itemNo));
            return (JSON.parse(q.itemsJson) as Params[])
              .filter((item) => !closed.has(item.no))
              .map((item) => {
                const job = jobs.get(q.id + ':' + item.no);
                const row = controls(q.id, item.no);
                const draftTitle =
                  row && row.title !== null
                    ? row.title || null
                    : typeof item.publishTitle === 'string' && item.publishTitle.trim()
                      ? item.publishTitle.trim()
                      : null;
                const draftTitleSource =
                  row && row.title !== null ? (row.title ? 'user' : null) : draftTitle ? 'ai' : null;
                const effectiveAccount = row ? row.account : (job?.reviewAccount ?? null);
                return {
                  quoteId: q.id,
                  itemNo: item.no,
                  videoId: item.videoId ?? q.id + ':' + item.no,
                  jobId: job?.id ?? null,
                  sequenceNo: job?.sequenceNo ?? null,
                  createdAt: job?.createdAt ?? q.createdAt,
                  batchDate: job?.batchDate ?? q.batchDate ?? null,
                  batchNo: job?.batchNo ?? q.batchNo ?? 1,
                  storyId: item.storyId,
                  title: item.title,
                  publishTitle: job ? job.publishTitle : draftTitle,
                  publishTitleSource: job ? (job.publishTitleSource ?? null) : draftTitleSource,
                  category: job?.category ?? item.category,
                  prompt: item.prompt,
                  modelId: q.modelId,
                  channel: q.channel,
                  durationSeconds: item.durationSeconds,
                  filePath: job?.filePath ?? null,
                  coverPath: job?.coverPath ?? null,
                  progress: row?.progress ?? dailyProgress(job, effectiveAccount),
                  account: effectiveAccount,
                  cloudState: job?.state ?? q.status,
                  derivativePaths: job ? paths.all(job.id) : [],
                };
              });
          }),
        };
      }
      case 'video.dailyDeleteDrafts':
        return db
          .transaction(() => {
            workspace('workspace.project', { projectId: p.projectId });
            const touched = new Set<string>();
            let deleted = 0;
            for (const requested of p.rows as DailyKey[]) {
              const q = quote(requested.quoteId);
              if (q.projectId !== p.projectId || !q.items.some((item: Params) => item.no === requested.itemNo)) {
                throw new Error('DAILY_ROW_NOT_IN_PROJECT');
              }
              const closed = q.closedItems.find((item: ClosedDraft) => item.itemNo === requested.itemNo) as ClosedDraft | undefined;
              if (closed) {
                if (closed.replacementQuoteId) throw new Error('DAILY_DRAFT_CLOSED');
                continue;
              }
              if (!q.pendingItemNumbers.includes(requested.itemNo)) throw new Error('DAILY_DRAFT_ALREADY_SUBMITTED');
              closeDraft(requested, p.now);
              db.prepare('DELETE FROM video_daily_controls WHERE quoteId=? AND itemNo=?').run(requested.quoteId, requested.itemNo);
              touched.add(requested.quoteId);
              deleted += 1;
            }
            for (const quoteId of touched) refreshQuoteStatus(quoteId);
            return { deleted };
          })
          .immediate();
      case 'video.dailyOne':
        return dailyItem(p.projectId, p.quoteId, p.itemNo);
      case 'video.dailyEdit':
        return db
          .transaction(() => {
            const { job, control } = dailyItem(p.projectId, p.quoteId, p.itemNo);
            const row: Controls = control ?? {
              title: job?.publishTitleSource === 'user' ? (job.publishTitle ?? null) : null,
              progress: null,
              account: job?.reviewAccount ?? null,
              revision: 0,
            };
            if (p.change.field === 'title') {
              row.title = p.change.value;
              if (job) {
                const nextTitle = p.change.value || null;
                db.prepare('UPDATE video_jobs SET publishTitle=?,publishTitleSource=?,updatedAt=? WHERE id=?').run(
                  nextTitle,
                  nextTitle ? 'user' : null,
                  Date.now(),
                  job.id,
                );
              }
            } else if (p.change.field === 'progress') {
              row.progress = p.change.value;
              if (row.progress === 'discarded') row.account = null;
            } else {
              const { accounts } = execute('video.publishAccounts', {}) as { accounts: { suffix: string }[] };
              if (p.change.value && !accounts.some((account) => account.suffix === p.change.value))
                throw new Error('VIDEO_REVIEW_ACCOUNT_UNKNOWN');
              row.account = p.change.value;
              if (row.account) row.progress = 'published';
              else if (row.progress === 'published') row.progress = null;
            }
            db.prepare(
              `INSERT INTO video_daily_controls VALUES(?,?,?,?,?,?)
            ON CONFLICT(quoteId,itemNo) DO UPDATE SET title=excluded.title,progress=excluded.progress,
            account=excluded.account,revision=excluded.revision`,
            ).run(p.quoteId, p.itemNo, row.title, row.progress, row.account, row.revision + 1);
            return { saved: true };
          })
          .immediate();
      case 'video.getJob': {
        const current = job(String(p.jobId));
        const derivativePaths = db
          .prepare("SELECT filePath FROM video_daily_derivatives WHERE jobId=? ORDER BY CASE kind WHEN '剪辑' THEN 0 ELSE 1 END, kind")
          .pluck()
          .all(current.id) as string[];
        return { ...current, derivativePaths };
      }
      case 'video.qcPending':
        return (
          db
            .prepare("SELECT id, filePath, bytes FROM video_jobs WHERE state = 'SAVED' AND qcState = 'PENDING' ORDER BY createdAt LIMIT 1")
            .get() ?? null
        );
      case 'video.finishQc':
        db.prepare(
          "UPDATE video_jobs SET qcState = ?, qcJson = ?, updatedAt = ? WHERE id = ? AND state = 'SAVED' AND qcState = 'PENDING'",
        ).run(p.result ? 'DONE' : 'FAILED', p.result ? JSON.stringify(p.result) : null, Date.now(), p.jobId);
        return { ok: true };
      case 'video.setTitle':
        return db
          .transaction(() => {
            const current = job(p.jobId);
            if (!['APPROVED', 'SENDING', 'ACCEPTED', 'RUNNING', 'SUCCEEDED', 'SAVED'].includes(current.state)) {
              throw new Error('VIDEO_JOB_NOT_SAVED');
            }
            if (p.source === 'ai' && current.publishTitleSource === 'user') {
              return { title: current.publishTitle, source: 'user' };
            }
            db.prepare('UPDATE video_jobs SET publishTitle = ?, publishTitleSource = ?, updatedAt = ? WHERE id = ?').run(
              p.title,
              p.source,
              Date.now(),
              p.jobId,
            );
            return { title: p.title, source: p.source };
          })
          .immediate();
      case 'video.requestCover':
        return db
          .transaction(() => {
            const current = job(p.jobId);
            if (current.state !== 'SAVED' || current.qcState !== 'DONE') throw new Error('VIDEO_COVER_QC_REQUIRED');
            if (db.prepare('SELECT 1 FROM video_review_moves WHERE jobId = ?').get(p.jobId)) throw new Error('VIDEO_REVIEW_BUSY');
            if (current.coverState === 'PENDING' || (current.coverPath && !p.overwrite)) throw new Error('VIDEO_COVER_EXISTS_OR_PENDING');
            if (p.second >= JSON.parse(current.qcJson).technical.durationSeconds) throw new Error('VIDEO_COVER_TIME_OUT_OF_RANGE');
            db.prepare("UPDATE video_jobs SET coverSecond = ?, coverState = 'PENDING', updatedAt = ? WHERE id = ?").run(
              p.second,
              Date.now(),
              p.jobId,
            );
            return { state: 'PENDING', second: p.second };
          })
          .immediate();
      case 'video.coverPending':
        return (
          db
            .prepare(
              "SELECT id, filePath, sequenceNo, coverSecond AS second FROM video_jobs WHERE state = 'SAVED' AND coverState = 'PENDING' ORDER BY updatedAt LIMIT 1",
            )
            .get() ?? null
        );
      case 'video.finishCover':
        db.prepare(
          "UPDATE video_jobs SET coverState = ?, coverPath = ?, updatedAt = ? WHERE id = ? AND state = 'SAVED' AND coverState = 'PENDING'",
        ).run(p.filePath ? 'DONE' : 'FAILED', p.filePath, Date.now(), p.jobId);
        return { ok: true };
      case 'video.publishAccounts': {
        const stored = db.prepare('SELECT json FROM video_publish_accounts WHERE id = 1').pluck().get();
        const raw: PublishAccount[] =
          typeof stored === 'string'
            ? (JSON.parse(stored) as PublishAccount[])
            : DEFAULT_PUBLISH_ACCOUNTS.map((account) => ({ ...account }));
        return {
          accounts: raw.map((account, index) => ({
            ...account,
            color: accountColorOf(account, index),
          })),
        };
      }
      case 'video.savePublishAccounts': {
        const normalized = ((p.accounts ?? []) as PublishAccount[]).map((account, index) => ({
          name: account.name,
          suffix: account.suffix,
          color: accountColorOf(account, index),
        }));
        db.prepare('INSERT INTO video_publish_accounts VALUES (1, ?) ON CONFLICT(id) DO UPDATE SET json = excluded.json').run(
          JSON.stringify(normalized),
        );
        return { accounts: normalized };
      }
      case 'video.reviewRecord': {
        const current = job(p.jobId);
        const actions = (
          db
            .prepare('SELECT action, detail, createdAt FROM video_job_actions WHERE jobId = ? ORDER BY rowid DESC LIMIT 100')
            .all(p.jobId) as { action: string; detail: string; createdAt: number }[]
        ).map((entry) => ({ ...entry, detail: JSON.parse(entry.detail) }));
        return { job: current, actions };
      }
      case 'video.reviewMoves':
        return db.prepare('SELECT jobId, phase, data FROM video_review_moves').all();
      case 'video.beginReviewMove':
        return db
          .transaction(() => {
            const current = job(p.jobId);
            if (
              current.state !== 'SAVED' ||
              current.filePath !== (p.move.daily?.priorPath ?? p.move.video.from) ||
              current.coverPath !== (p.move.daily ? (p.move.daily.priorCoverPath ?? null) : (p.move.cover?.from ?? null))
            ) {
              throw new Error('VIDEO_REVIEW_STATE_CHANGED');
            }
            if (p.move.action === 'relabel') {
              const from = videoNameParts(path.basename(current.filePath));
              const to = videoNameParts(path.basename(p.move.video.to));
              const derivatives = db.prepare('SELECT 1 FROM video_daily_derivatives WHERE jobId=?').get(current.id);
              if (
                !from ||
                !to ||
                from.title !== to.title ||
                from.version !== to.version ||
                to.version < 2 ||
                to.sequence !== p.move.sequenceNo ||
                p.move.video.hash !== current.sha256 ||
                path.dirname(p.move.video.to) !== path.dirname(current.filePath) ||
                path.extname(p.move.video.to) !== path.extname(current.filePath) ||
                p.move.video.from !== current.filePath ||
                p.move.basePath !== p.move.video.to ||
                p.move.daily ||
                current.reviewBasePath ||
                current.coverPath ||
                derivatives
              )
                throw new Error('VIDEO_RENAME_SCOPE_MISMATCH');
            }
            if (p.move.daily && (controls(current.quoteId, current.itemNo)?.revision ?? 0) !== p.move.daily.revision) {
              throw new Error('DAILY_ROW_CHANGED');
            }
            if (current.coverState === 'PENDING' || db.prepare('SELECT 1 FROM video_review_moves WHERE jobId = ?').get(p.jobId)) {
              throw new Error('VIDEO_REVIEW_BUSY');
            }
            db.prepare("INSERT INTO video_review_moves VALUES (?, 'PREPARED', ?)").run(p.jobId, JSON.stringify(p.move));
            recordAction(p.jobId, 'REVIEW_MOVE_PREPARED', {
              from: p.move.video.from,
              to: p.move.video.to,
              cover: p.move.cover ?? null,
            });
          })
          .immediate();
      case 'video.commitReviewMove':
        return db
          .transaction(() => {
            const data = db.prepare("SELECT data FROM video_review_moves WHERE jobId = ? AND phase = 'PREPARED'").pluck().get(p.jobId);
            if (typeof data !== 'string') throw new Error('VIDEO_REVIEW_STATE_CHANGED');
            const move = JSON.parse(data);
            const current = job(p.jobId);
            const relabel = move.action === 'relabel';
            const updated = transition(p.jobId, ['SAVED'], {
              filePath: move.video.to,
              coverPath: move.cover?.to ?? null,
              reviewBasePath: move.basePath,
              ...(relabel ? { sequenceNo: move.sequenceNo } : {}),
              reviewStatus: relabel
                ? current.reviewStatus
                : move.action === 'discard'
                  ? 'DISCARDED'
                  : move.daily
                    ? move.account
                      ? 'APPROVED'
                      : null
                    : 'APPROVED',
              reviewAccount: relabel ? current.reviewAccount : move.account,
            });
            if (move.daily) {
              db.prepare('DELETE FROM video_daily_derivatives WHERE jobId=?').run(p.jobId);
              const insert = db.prepare('INSERT INTO video_daily_derivatives VALUES(?,?,?,?,?)');
              for (const derived of move.daily.derivatives) insert.run(p.jobId, derived.kind, derived.to, derived.hash, derived.bytes);
              if (move.daily.detectedDiscard && (controls(updated.quoteId, updated.itemNo)?.revision ?? 0) === move.daily.revision) {
                db.prepare(
                  `INSERT INTO video_daily_controls VALUES(?,?,?,'discarded',NULL,1)
                  ON CONFLICT(quoteId,itemNo) DO UPDATE SET progress='discarded',account=NULL,revision=revision+1`,
                ).run(updated.quoteId, updated.itemNo, updated.publishTitleSource === 'user' ? (updated.publishTitle ?? null) : null);
              }
            }
            db.prepare("UPDATE video_review_moves SET phase = 'COMMITTED' WHERE jobId = ?").run(p.jobId);
            recordAction(
              p.jobId,
              relabel
                ? 'VIDEO_NAME_CORRECTED'
                : move.daily
                  ? 'DAILY_SYNC'
                  : move.action === 'approve'
                    ? 'REVIEW_APPROVE'
                    : 'REVIEW_DISCARD',
              {
                from: move.video.from,
                to: move.video.to,
                cover: move.cover ?? null,
                account: move.account,
                watched: move.watched,
                heard: move.heard,
              },
            );
            return updated;
          })
          .immediate();
      case 'video.clearReviewMove':
        return db
          .transaction(() => {
            const result = db.prepare('DELETE FROM video_review_moves WHERE jobId = ? AND phase = ?').run(p.jobId, p.phase);
            if (result.changes && p.phase === 'PREPARED') recordAction(p.jobId, 'REVIEW_MOVE_ABORTED', { code: p.code });
          })
          .immediate();
      case 'video.checkAttachTask':
        return attachable(p.jobId, p.taskId);
      case 'video.recordAttachMiss':
        return db
          .transaction(() => {
            unknownJob(p.jobId);
            recordAction(p.jobId, 'ATTACH_NOT_FOUND', { taskId: p.taskId });
          })
          .immediate();
      case 'video.attachTask':
        return db
          .transaction(() => {
            attachable(p.jobId, p.taskId);
            transition(p.jobId, ['UNKNOWN'], {
              state: 'ACCEPTED',
              taskId: p.taskId,
              errorCode: null,
              errorMessage: null,
              nextPollAt: 0,
            });
            recordAction(p.jobId, 'ATTACH_TASK', { taskId: p.taskId });
            return observe(p.jobId, p.status, p.pollDelayMs);
          })
          .immediate();
      case 'video.markNotCreated':
        return db
          .transaction(() => {
            const updated = transition(p.jobId, ['UNKNOWN'], {
              state: 'VOID_NOT_CREATED',
              errorCode: null,
              errorMessage: p.note,
              nextPollAt: 0,
            });
            recordAction(p.jobId, 'MARK_NOT_CREATED', { note: p.note });
            return updated;
          })
          .immediate();

      case 'video.markSending': {
        if (updateHold) throw new Error('VIDEO_UPDATE_IN_PROGRESS');
        const pending = job(p.jobId);
        if (!isAllowedSpec(pending.modelId, pending.channel, pending.resolution, pending.upstreamModel)) {
          throw new Error(VIDEO_SPEC_LOCKED);
        }
        return transition(p.jobId, ['APPROVED'], { state: 'SENDING' });
      }
      case 'video.markAccepted':
        return transition(p.jobId, ['SENDING'], {
          state: 'ACCEPTED',
          taskId: p.taskId,
          nextPollAt: Number(p.nextPollAt ?? Date.now() + 15000),
        });
      case 'video.markRejected':
        return transition(p.jobId, ['SENDING'], { state: 'REJECTED', errorCode: p.code, errorMessage: p.message });
      case 'video.markUnknown':
        return transition(p.jobId, ['SENDING'], { state: 'UNKNOWN', errorCode: p.code });
      case 'video.observe':
        return observe(p.jobId, p.status, Number(p.pollDelayMs ?? 15000));
      case 'video.outputNames': {
        const current = job(p.jobId);
        return db
          .prepare(
            'SELECT COALESCE(reviewBasePath,filePath,plannedFilePath) AS basePath, sequenceNo FROM video_jobs ' +
              "WHERE projectId=? AND groupKey=? AND id<>? AND (state='SAVED' OR plannedFilePath IS NOT NULL)",
          )
          .all(current.projectId, p.groupKey, current.id);
      }
      case 'video.reserveOutput':
        return transition(p.jobId, ['SUCCEEDED'], {
          plannedFilePath: p.filePath,
          sha256: p.sha256,
          bytes: p.bytes,
          groupKey: p.groupKey,
          sequenceNo: p.sequenceNo,
        });
      case 'video.markSaved': {
        const current = job(p.jobId);
        if (!current.plannedFilePath || !current.sha256 || !current.bytes) throw new Error('VIDEO_OUTPUT_NOT_RESERVED');
        return transition(p.jobId, ['SUCCEEDED'], {
          state: 'SAVED',
          filePath: current.plannedFilePath,
          plannedFilePath: null,
          errorCode: null,
          errorMessage: null,
        });
      }
      case 'video.markSaveError':
        return transition(p.jobId, ['SUCCEEDED'], { errorCode: p.code, errorMessage: p.message, nextPollAt: Date.now() + 60_000 });
      default:
        throw new Error('VIDEO_COMMAND_UNKNOWN');
    }
  };
}
