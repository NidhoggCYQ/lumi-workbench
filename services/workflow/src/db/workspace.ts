import type Database from 'better-sqlite3';
import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import {
  FISHING_PROJECT_ID,
  FANYING_PROJECT_ID,
  FANYING_QIYI_PROJECT_ID,
  GUGA_PROJECT_ID,
} from '../../../../packages/contracts/src/project-library.js';
import { WorkspaceId } from '../../../../packages/contracts/src/workspace.js';

type Params = Record<string, unknown>;
type ChatRow = {
  id: string;
  projectId: string;
  sessionId: string;
  title: string;
  draft: string;
  boundBatchId: string | null;
  bindingRevision: number;
};
const DEFAULT_PROJECT = GUGA_PROJECT_ID;

// Called only by the existing exclusive DB worker. No second SQLite writer.
export function workspaceCommands(db: Database.Database) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS workspace_projects (
      id TEXT PRIMARY KEY, name TEXT NOT NULL, createdAt INTEGER NOT NULL, updatedAt INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS workspace_chats (
      id TEXT PRIMARY KEY, projectId TEXT NOT NULL REFERENCES workspace_projects(id),
      sessionId TEXT NOT NULL UNIQUE, title TEXT NOT NULL, draft TEXT NOT NULL DEFAULT '',
      boundBatchId TEXT REFERENCES batches(id), bindingRevision INTEGER NOT NULL DEFAULT 0,
      createdAt INTEGER NOT NULL, updatedAt INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS workspace_messages (
      id TEXT PRIMARY KEY, chatId TEXT NOT NULL REFERENCES workspace_chats(id),
      role TEXT NOT NULL CHECK(role IN ('user','assistant')), body TEXT NOT NULL,
      pending INTEGER NOT NULL DEFAULT 0, createdAt INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS workspace_messages_by_chat ON workspace_messages(chatId, createdAt);
    CREATE TABLE IF NOT EXISTS workspace_tool_traces (
      id TEXT PRIMARY KEY, chatId TEXT NOT NULL REFERENCES workspace_chats(id),
      assistantId TEXT NOT NULL REFERENCES workspace_messages(id), callId TEXT NOT NULL, tool TEXT NOT NULL,
      status TEXT NOT NULL CHECK(status IN ('RUNNING','SUCCEEDED','FAILED','INTERRUPTED')),
      label TEXT NOT NULL, sourceSha256 TEXT, code TEXT, startedAt INTEGER NOT NULL, completedAt INTEGER
    );
    CREATE INDEX IF NOT EXISTS workspace_tools_chat ON workspace_tool_traces(chatId, startedAt);
  `);
  const getChat = (projectId: unknown, id: unknown): ChatRow => {
    const row = db
      .prepare('SELECT * FROM workspace_chats WHERE id=? AND projectId=?')
      .get(WorkspaceId.parse(id), WorkspaceId.parse(projectId)) as ChatRow | undefined;
    if (!row) throw new Error('CHAT_NOT_IN_PROJECT');
    return row;
  };
  const project = (id: unknown) => {
    const row = db.prepare('SELECT * FROM workspace_projects WHERE id=?').get(WorkspaceId.parse(id));
    if (!row) throw new Error('PROJECT_NOT_FOUND');
    return row;
  };
  const fullChat = (p: Params) => {
    const chat = getChat(p.projectId, p.id);
    const messages = db
      .prepare('SELECT id,role,body AS text,pending,createdAt FROM workspace_messages WHERE chatId=? ORDER BY rowid')
      .all(chat.id) as Record<string, unknown>[];
    const toolTraces = db.prepare('SELECT * FROM workspace_tool_traces WHERE chatId=? ORDER BY rowid').all(chat.id);
    return { ...chat, messages: messages.map((m) => ({ ...m, pending: m.pending === 1 })), toolTraces };
  };
  function execute(method: string, p: Params): unknown {
    switch (method) {
      case 'workspace.bootstrap':
        return db
          .transaction(() => {
            const now = Date.now();
            const ensureProject = db.prepare('INSERT OR IGNORE INTO workspace_projects VALUES(?,?,?,?)');
            ensureProject.run(DEFAULT_PROJECT, '咕嘎噜咪', now, now);
            db.prepare("UPDATE workspace_projects SET name='咕嘎噜咪' WHERE id=? AND name='我的创作项目'").run(DEFAULT_PROJECT);
            ensureProject.run(FANYING_PROJECT_ID, '凡应', now, now);
            ensureProject.run(FANYING_QIYI_PROJECT_ID, '凡应-奇异', now, now);
            ensureProject.run(FISHING_PROJECT_ID, '钓鱼：巨物猎手', now, now);
            if (!db.prepare("SELECT value FROM meta WHERE key='workspaceImportV1'").get()) {
              // Only the caller's own previous M0 development profile is accepted here.
              const legacy = Array.isArray(p.legacy) ? p.legacy : [];
              for (const raw of legacy) {
                const c = raw as {
                  id: string;
                  sessionId: string;
                  title: string;
                  messages: { role: string; text: string; pending?: boolean }[];
                };
                WorkspaceId.parse(c.id);
                WorkspaceId.parse(c.sessionId);
                if (db.prepare('SELECT 1 FROM workspace_chats WHERE id=?').get(c.id)) continue;
                db.prepare('INSERT INTO workspace_chats(id,projectId,sessionId,title,createdAt,updatedAt) VALUES(?,?,?,?,?,?)').run(
                  c.id,
                  DEFAULT_PROJECT,
                  c.sessionId,
                  c.title.slice(0, 80),
                  now,
                  now,
                );
                for (const m of c.messages) {
                  if (!['user', 'assistant'].includes(m.role) || typeof m.text !== 'string')
                    throw new Error('LEGACY_DEVELOPMENT_MESSAGE_INVALID');
                  db.prepare('INSERT INTO workspace_messages VALUES(?,?,?,?,?,?)').run(
                    randomUUID(),
                    c.id,
                    m.role,
                    m.text,
                    m.pending ? 1 : 0,
                    now,
                  );
                }
              }
              db.prepare("INSERT INTO meta VALUES('workspaceImportV1','1')").run();
            }
            db.prepare('UPDATE workspace_messages SET pending=0,body=body||? WHERE pending=1').run(
              '\n[上次回复已中断；保留原会话，没有自动重发。]',
            );
            db.prepare(
              "UPDATE workspace_tool_traces SET status='INTERRUPTED',code='PROCESS_INTERRUPTED',label='上次工具读取中断',completedAt=? WHERE status='RUNNING'",
            ).run(now);
            return { defaultProjectId: DEFAULT_PROJECT };
          })
          .immediate();
      case 'workspace.summary':
        return {
          projects: db.prepare('SELECT * FROM workspace_projects ORDER BY createdAt,rowid').all(),
          chats: db
            .prepare(
              'SELECT id,projectId,sessionId,title,boundBatchId,bindingRevision,updatedAt FROM workspace_chats ORDER BY updatedAt DESC,rowid DESC',
            )
            .all(),
        };
      case 'workspace.createProject': {
        if (typeof p.name !== 'string' || !p.name.trim() || p.name.trim().length > 80) throw new Error('PROJECT_NAME_INVALID');
        const id = randomUUID(),
          now = Date.now();
        db.prepare('INSERT INTO workspace_projects VALUES(?,?,?,?)').run(id, p.name.trim(), now, now);
        return project(id);
      }
      case 'workspace.project':
        return project(p.projectId);
      case 'workspace.newChat': {
        project(p.projectId);
        const id = randomUUID(),
          sessionId = randomUUID(),
          now = Date.now();
        db.prepare('INSERT INTO workspace_chats(id,projectId,sessionId,title,createdAt,updatedAt) VALUES(?,?,?,?,?,?)').run(
          id,
          p.projectId,
          sessionId,
          typeof p.title === 'string' && p.title.trim() ? p.title.trim().slice(0, 40) : '新对话',
          now,
          now,
        );
        return fullChat({ projectId: p.projectId, id });
      }
      case 'workspace.getChat':
        return fullChat(p);
      case 'workspace.deleteChat':
        return db
          .transaction(() => {
            const chat = getChat(p.projectId, p.id);
            if (db.prepare('SELECT 1 FROM workspace_messages WHERE chatId=? AND pending=1').get(chat.id)) throw new Error('CHAT_BUSY');
            if (
              chat.boundBatchId ||
              db.prepare('SELECT 1 FROM video_quotes WHERE chatId=?').get(chat.id) ||
              db.prepare('SELECT 1 FROM workspace_production_plans WHERE projectId=? AND chatId=?').get(chat.projectId, chat.id)
            ) {
              throw new Error('CHAT_HAS_PRODUCTION_RECORDS');
            }
            if (db.prepare('SELECT 1 FROM mcp_sessions WHERE chatId=?').get(chat.id)) throw new Error('CHAT_EXTERNAL_BOUND');
            db.prepare('DELETE FROM workspace_tool_traces WHERE chatId=?').run(chat.id);
            db.prepare('DELETE FROM workspace_messages WHERE chatId=?').run(chat.id);
            db.prepare('DELETE FROM workspace_chats WHERE projectId=? AND id=?').run(chat.projectId, chat.id);
            return { deleted: true };
          })
          .immediate();
      case 'workspace.saveDraft': {
        const chat = getChat(p.projectId, p.id);
        if (typeof p.text !== 'string' || p.text.length > 12000) throw new Error('DRAFT_INVALID');
        db.prepare('UPDATE workspace_chats SET draft=? WHERE id=?').run(p.text, chat.id);
        return { saved: true };
      }
      case 'workspace.startTurn':
        return db
          .transaction(() => {
            const chat = getChat(p.projectId, p.id);
            if (typeof p.text !== 'string' || !p.text.trim() || p.text.length > 12000) throw new Error('MESSAGE_INVALID');
            if (db.prepare('SELECT 1 FROM workspace_messages WHERE chatId=? AND pending=1').get(chat.id)) throw new Error('CHAT_BUSY');
            const count = (db.prepare('SELECT COUNT(*) AS n FROM workspace_messages WHERE chatId=?').get(chat.id) as { n: number }).n;
            const now = Date.now(),
              assistantId = randomUUID();
            db.prepare('INSERT INTO workspace_messages VALUES(?,?,?,?,0,?)').run(randomUUID(), chat.id, 'user', p.text, now);
            db.prepare('INSERT INTO workspace_messages VALUES(?,?,?,?,1,?)').run(assistantId, chat.id, 'assistant', '', now);
            db.prepare('UPDATE workspace_chats SET title=?,draft=?,updatedAt=? WHERE id=?').run(
              count === 0 ? p.text.slice(0, 24) : chat.title,
              '',
              now,
              chat.id,
            );
            return { ...chat, previousCount: count, assistantId };
          })
          .immediate();
      case 'workspace.finishTurn': {
        const chat = getChat(p.projectId, p.id);
        if (typeof p.text !== 'string') throw new Error('REPLY_INVALID');
        const result = db
          .prepare('UPDATE workspace_messages SET body=?,pending=0 WHERE id=? AND chatId=? AND role=? AND pending=1')
          .run(p.text, p.assistantId, chat.id, 'assistant');
        if (result.changes !== 1) throw new Error('TURN_NOT_PENDING');
        db.prepare('UPDATE workspace_chats SET updatedAt=? WHERE id=?').run(Date.now(), chat.id);
        return fullChat(p);
      }
      case 'workspace.toolStart': {
        const chat = getChat(p.projectId, p.id);
        if (chat.sessionId !== p.sessionId) throw new Error('TOOL_SCOPE_MISMATCH');
        if (
          !db
            .prepare("SELECT 1 FROM workspace_messages WHERE id=? AND chatId=? AND role='assistant' AND pending=1")
            .get(p.assistantId, chat.id)
        )
          throw new Error('TURN_NOT_PENDING');
        const tool = z
          .enum([
            'lumi_project_read',
            'lumi_context_read',
            'lumi_assets_search',
            'lumi_batch_query',
            'lumi_media_command',
            'lumi_story_draft',
            'lumi_video_models',
            'lumi_quote_create',
            'lumi_quote_confirm',
            'lumi_video_status',
            'lumi_video_qc',
            'lumi_video_title_set',
            'lumi_video_cover_set',
          ])
          .parse(p.tool);
        db.prepare('INSERT INTO workspace_tool_traces VALUES(?,?,?,?,?,?,?,?,?,?,?)').run(
          WorkspaceId.parse(p.traceId),
          chat.id,
          p.assistantId,
          z.string().min(1).max(200).parse(p.callId),
          tool,
          'RUNNING',
          '正在核对本地资料',
          null,
          null,
          Date.now(),
          null,
        );
        return { recorded: true };
      }
      case 'workspace.toolFinish': {
        const chat = getChat(p.projectId, p.id),
          completedAt = Date.now();
        if (chat.sessionId !== p.sessionId) throw new Error('TOOL_SCOPE_MISMATCH');
        const status = z.enum(['SUCCEEDED', 'FAILED']).parse(p.status);
        const label = z.string().max(160).parse(p.label),
          code = z
            .string()
            .regex(/^[A-Z][A-Z0-9_]{2,80}$/)
            .nullable()
            .parse(p.code);
        const sha = z
          .string()
          .regex(/^[0-9a-f]{64}$/)
          .nullable()
          .parse(p.sourceSha256);
        const changed = db
          .prepare(
            "UPDATE workspace_tool_traces SET status=?,label=?,sourceSha256=?,code=?,completedAt=? WHERE id=? AND chatId=? AND assistantId=? AND status='RUNNING'",
          )
          .run(status, label, sha, code, completedAt, p.traceId, chat.id, p.assistantId);
        if (changed.changes !== 1) throw new Error('TOOL_TRACE_NOT_RUNNING');
        return { completedAt };
      }
      case 'workspace.bindBatch':
        return db
          .transaction(() => {
            const chat = getChat(p.projectId, p.id);
            if (p.batchId !== null) {
              const b = db.prepare('SELECT id FROM batches WHERE id=? AND projectId=?').get(WorkspaceId.parse(p.batchId), chat.projectId);
              if (!b) throw new Error('BATCH_NOT_IN_PROJECT');
            }
            if (chat.bindingRevision !== p.expectedRevision) throw new Error('BINDING_REVISION_CONFLICT');
            db.prepare('UPDATE workspace_chats SET boundBatchId=?,bindingRevision=bindingRevision+1 WHERE id=?').run(p.batchId, chat.id);
            return fullChat(p);
          })
          .immediate();
      default:
        throw new Error('WORKSPACE_COMMAND_DENIED');
    }
  }
  return execute;
}
