// Dedicated, application-owned media process. No upstream Web/MCP server runs.
import { readFileSync, mkdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { sql } from 'drizzle-orm';
import { z } from 'zod';
import { getDb } from '@/core/workspace-lib/db-adapter';
import { closeSqliteDb } from '@/core/db/sqlite';
import { createLumiDocumentGateway } from '@/core/lumi/document-gateway';
import { acquireOwner } from './lumi-media-owner';

const home = process.env.BEATDESIGN_DATA_DIR;
if (!home || !process.send) throw new Error('OWNED_MEDIA_PROCESS_REQUIRED');
mkdirSync(home, { recursive: true });
const releaseOwner = acquireOwner(resolve(home, 'local.db'));
const gateway = createLumiDocumentGateway();
const Id = z.string().regex(/^[a-zA-Z0-9_-]{1,128}$/);
const View = z.object({ projectId: Id, viewId: z.string().uuid() }).strict();
const views = new Map<string, { projectId: string; owner: { kind: 'ui'; id: string }; epoch: number }>();
let initialized = false;
const database = async () => getDb();
function view(raw: unknown) {
  const p = View.parse(raw),
    v = views.get(p.viewId);
  if (!v || v.projectId !== p.projectId) throw new Error('CANVAS_VIEW_NOT_ACTIVE');
  return { p, v };
}
async function policy(projectId: string) {
  const rows = await (await database()).all(sql`SELECT mode,chat_id AS chatId FROM lumi_edit_control WHERE project_id=${projectId}`);
  return rows[0] as any;
}
async function setPolicy(projectId: string, mode: string, chatId: string | null) {
  await (
    await database()
  ).run(
    sql`INSERT INTO lumi_edit_control(project_id,mode,chat_id) VALUES(${projectId},${mode},${chatId}) ON CONFLICT(project_id) DO UPDATE SET mode=excluded.mode,chat_id=excluded.chat_id`,
  );
}
async function inspect(projectId: string) {
  return { ...(await gateway.inspect(projectId)), control: await policy(projectId) };
}
async function execute(method: string, p: any): Promise<any> {
  if (method === 'init') {
    if (initialized) throw new Error('MEDIA_ALREADY_INITIALIZED');
    const db = await database();
    const existing = await db.all(sql`SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%'`);
    if (!existing.length) {
      const ddl = readFileSync(resolve(import.meta.dirname, 'lumi-schema.sql'), 'utf8');
      await db.$client.executeMultiple(
        'BEGIN IMMEDIATE;\n' +
          ddl +
          "\nCREATE TABLE lumi_runtime_meta(key TEXT PRIMARY KEY,value TEXT NOT NULL); INSERT INTO lumi_runtime_meta VALUES('schema','1'); COMMIT;",
      );
    }
    const meta = await db.all(sql`SELECT value FROM lumi_runtime_meta WHERE key='schema'`);
    if (meta[0]?.value !== '1') throw new Error('MEDIA_SCHEMA_RECOVERY_REQUIRED');
    await db.run(sql`CREATE TABLE IF NOT EXISTS lumi_edit_control(project_id TEXT PRIMARY KEY,mode TEXT NOT NULL,chat_id TEXT)`);
    // The OS process owner above has proved the previous owned process is dead.
    // Fence its stale editors; this is not permission for an Agent to edit.
    await db.run(sql`UPDATE lumi_document_lease SET holder=NULL,actor_kind=NULL,epoch=epoch+1,lease_until=0 WHERE holder IS NOT NULL`);
    await db.run(sql`UPDATE lumi_edit_control SET mode='CLOSED',chat_id=NULL`);
    initialized = true;
    return { ready: true };
  }
  if (!initialized) throw new Error('MEDIA_NOT_READY');
  if (method === 'open') {
    const input = z
      .object({ projectId: Id, name: z.string().min(1).max(80), viewId: z.string().uuid() })
      .strict()
      .parse(p);
    if (views.has(input.viewId)) throw new Error('CANVAS_VIEW_ALREADY_OPEN');
    await gateway.ensure(input.projectId, input.name);
    const current = await gateway.inspect(input.projectId),
      owner = { kind: 'ui', id: input.viewId } as const;
    const lease = await gateway.acquire(input.projectId, owner, current.lease.epoch);
    views.set(input.viewId, { projectId: input.projectId, owner, epoch: lease.epoch });
    await setPolicy(input.projectId, 'UI_EDITING', null);
    return inspect(input.projectId);
  }
  if (method === 'lookup') {
    Id.parse(p.projectId);
    try {
      const s = await inspect(p.projectId);
      return { documentId: s.documentId, revision: s.revision, control: s.control, nodeCount: s.snapshot.cards.length };
    } catch (e) {
      if ((e as Error).message === 'DOCUMENT_NOT_FOUND') return null;
      throw e;
    }
  }
  if (method === 'agentApply') {
    const input = z.object({ projectId: Id, chatId: Id, sessionId: Id, command: z.unknown() }).strict().parse(p);
    const access = await policy(input.projectId);
    if (access?.mode !== 'PAUSED_FOR_AGENT' || access.chatId !== input.chatId) throw new Error('CANVAS_PAUSE_REQUIRED');
    const s = await gateway.inspect(input.projectId),
      owner = { kind: 'agent', id: input.sessionId } as const;
    const lease = await gateway.acquire(input.projectId, owner, s.lease.epoch);
    try {
      return await gateway.apply(input.projectId, owner, { ...(input.command as any), leaseEpoch: lease.epoch });
    } finally {
      const last = await gateway.inspect(input.projectId);
      await gateway.release(input.projectId, owner, lease.epoch, last.revision);
    }
  }
  if (method === 'shutdown') {
    for (const v of views.values())
      try {
        const s = await gateway.inspect(v.projectId);
        if (s.lease.holder === v.owner.id) await gateway.release(v.projectId, v.owner, v.epoch, s.revision);
      } catch {}
    views.clear();
    await closeSqliteDb();
    releaseOwner();
    return { closed: true };
  }
  const { v } = view({ projectId: p.projectId, viewId: p.viewId });
  if (method === 'inspect') return inspect(v.projectId);
  if (method === 'heartbeat') {
    if ((await policy(v.projectId))?.mode !== 'UI_EDITING') return { paused: true };
    const lease = await gateway.acquire(v.projectId, v.owner, v.epoch);
    v.epoch = lease.epoch;
    return lease;
  }
  if (method === 'resume') {
    const s = await gateway.inspect(v.projectId),
      lease = await gateway.acquire(v.projectId, v.owner, s.lease.epoch);
    v.epoch = lease.epoch;
    await setPolicy(v.projectId, 'UI_EDITING', null);
    return inspect(v.projectId);
  }
  if (method === 'pause') {
    Id.parse(p.chatId);
    z.number().int().positive().parse(p.revision);
    await gateway.release(v.projectId, v.owner, v.epoch, p.revision);
    await setPolicy(v.projectId, 'PAUSED_FOR_AGENT', p.chatId);
    return inspect(v.projectId);
  }
  if (method === 'applyUi') {
    if ((await policy(v.projectId))?.mode !== 'UI_EDITING') throw new Error('CANVAS_EDITING_PAUSED');
    const receipt = await gateway.applyUi(v.projectId, v.owner, { ...p.command, leaseEpoch: v.epoch });
    return { receipt, ...(await inspect(v.projectId)) };
  }
  if (method === 'receipt') return gateway.receipt(v.projectId, p.operationId);
  if (method === 'close') {
    const s = await gateway.inspect(v.projectId);
    if (s.lease.holder === v.owner.id) await gateway.release(v.projectId, v.owner, v.epoch, s.revision);
    views.delete(p.viewId);
    await setPolicy(v.projectId, 'CLOSED', null);
    return { closed: true };
  }
  throw new Error('MEDIA_METHOD_DENIED');
}
let pending = Promise.resolve();
process.on('message', (message: any) => {
  pending = pending.then(async () => {
    try {
      const result = await execute(message.method, message.params ?? {});
      process.send?.({ id: message.id, result });
      if (message.method === 'shutdown') process.disconnect?.();
    } catch (e) {
      const messageText = e instanceof Error ? e.message : '';
      process.send?.({
        id: message.id,
        error:
          e instanceof z.ZodError
            ? 'MEDIA_INPUT_INVALID'
            : /^[A-Z][A-Z0-9_]{2,80}$/.test(messageText)
              ? messageText
              : 'MEDIA_OPERATION_FAILED',
      });
    }
  });
});
process.on('disconnect', () => {
  void pending.finally(async () => {
    await closeSqliteDb();
    try {
      releaseOwner();
    } finally {
      process.exit(0);
    }
  });
});
