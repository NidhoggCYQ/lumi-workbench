import { simulationResults } from './simulation-results.js';
import { productionPlans } from './production-plans.js';
import { simulationQuote, simulationRoute } from '../simulation-quote.js';
import { parentPort, workerData } from 'node:worker_threads';
import Database from 'better-sqlite3';
import { acquireOwner } from './owner.js';
import { workspaceCommands } from './workspace.js';
import { aiCommands } from './ai.js';
import { productionCommands } from './production.js';
import { analyticsCommands } from './analytics.js';
import { customizationCommands } from './customization.js';
import { episodeCommands } from './episodes.js';
import { randomUUID } from 'node:crypto';
import { Review, Quote } from '../../../../packages/contracts/src/command.js';
import { reviewHash, quoteHash, approvalHash, verifyProof, hash } from '../../../../packages/domain/src/hash.js';

type Row = Record<string, unknown>;
const data = workerData as { path: string; approvalKey: string; capacity: number };
const releaseOwner = acquireOwner(data.path);
const db = new Database(data.path);
db.pragma('journal_mode = WAL');
db.pragma('synchronous = FULL');
db.pragma('foreign_keys = ON');
db.pragma('busy_timeout = 5000');
db.exec(`
CREATE TABLE IF NOT EXISTS meta(key TEXT PRIMARY KEY,value TEXT NOT NULL);
INSERT OR IGNORE INTO meta VALUES('schema','1'),('dispatcher','STOPPED'),('policyRevision','0');
CREATE TABLE IF NOT EXISTS origins(id TEXT PRIMARY KEY,projectId TEXT NOT NULL,sourceEventId TEXT NOT NULL,batchId TEXT NOT NULL UNIQUE,UNIQUE(projectId,sourceEventId));
CREATE TABLE IF NOT EXISTS batches(id TEXT PRIMARY KEY,projectId TEXT NOT NULL,revision INTEGER NOT NULL,reviewJson TEXT NOT NULL,reviewHash TEXT NOT NULL,holder TEXT,epoch INTEGER NOT NULL DEFAULT 0,leaseUntil INTEGER NOT NULL DEFAULT 0);
CREATE TABLE IF NOT EXISTS quote_requests(id TEXT PRIMARY KEY,batchId TEXT NOT NULL,reviewHash TEXT NOT NULL,status TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS quotes(id TEXT PRIMARY KEY,requestId TEXT NOT NULL UNIQUE,json TEXT NOT NULL,hash TEXT NOT NULL,FOREIGN KEY(requestId) REFERENCES quote_requests(id));
CREATE TABLE IF NOT EXISTS nonces(nonce TEXT PRIMARY KEY,batchId TEXT NOT NULL,quoteId TEXT NOT NULL,snapshotHash TEXT NOT NULL,expiresAt INTEGER NOT NULL,used INTEGER NOT NULL DEFAULT 0);
CREATE TABLE IF NOT EXISTS approvals(batchId TEXT PRIMARY KEY,quoteId TEXT NOT NULL,snapshotHash TEXT NOT NULL,expiresAt INTEGER NOT NULL,nonce TEXT NOT NULL UNIQUE);
CREATE TABLE IF NOT EXISTS attempts(id TEXT PRIMARY KEY,intentId TEXT NOT NULL UNIQUE,batchId TEXT NOT NULL,creativeUnitId TEXT NOT NULL,projectId TEXT NOT NULL,pool TEXT NOT NULL,accountScope TEXT NOT NULL,region TEXT NOT NULL,provider TEXT NOT NULL,state TEXT NOT NULL,providerTaskId TEXT,reviewHash TEXT NOT NULL,quoteHash TEXT NOT NULL,epoch INTEGER NOT NULL,policyRevision INTEGER NOT NULL,error TEXT,UNIQUE(provider,accountScope,region,providerTaskId));
CREATE TABLE IF NOT EXISTS unit_guards(projectId TEXT NOT NULL,creativeUnitId TEXT NOT NULL,attemptId TEXT NOT NULL UNIQUE,PRIMARY KEY(projectId,creativeUnitId),FOREIGN KEY(attemptId) REFERENCES attempts(id));
CREATE TABLE IF NOT EXISTS outbox(attemptId TEXT PRIMARY KEY,status TEXT NOT NULL,FOREIGN KEY(attemptId) REFERENCES attempts(id));
CREATE TABLE IF NOT EXISTS holds(scope TEXT PRIMARY KEY,reason TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS events(sequence INTEGER PRIMARY KEY AUTOINCREMENT,eventId TEXT NOT NULL UNIQUE,projectId TEXT NOT NULL,aggregateId TEXT NOT NULL,aggregateRevision INTEGER NOT NULL,type TEXT NOT NULL,payload TEXT NOT NULL);
`);
if (db.prepare("SELECT value FROM meta WHERE key='schema'").pluck().get() !== '1') throw new Error('SCHEMA_RECOVERY_REQUIRED');
const workspaceExecute = workspaceCommands(db);
const aiExecute = aiCommands(db);
const videoExecute = productionCommands(db, workspaceExecute);
const analyticsExecute = analyticsCommands(db, workspaceExecute);
const customExecute = customizationCommands(db);
const episodeExecute = episodeCommands(db, workspaceExecute);
const plans = productionPlans(db);
function row(sql: string, ...params: unknown[]): Row | undefined {
  return db.prepare(sql).get(...params) as Row | undefined;
}
function all(sql: string, ...params: unknown[]): Row[] {
  return db.prepare(sql).all(...params) as Row[];
}
function run(sql: string, ...params: unknown[]): void {
  db.prepare(sql).run(...params);
}
function event(b: Row, type: string, payload: unknown): void {
  run(
    'INSERT INTO events(eventId,projectId,aggregateId,aggregateRevision,type,payload) VALUES(?,?,?,?,?,?)',
    randomUUID(),
    b.projectId,
    b.id,
    b.revision ?? 0,
    type,
    JSON.stringify(payload),
  );
}
function batch(id: string): Row {
  const b = row('SELECT * FROM batches WHERE id=?', id);
  if (!b) throw new Error('BATCH_NOT_FOUND');
  return b;
}
function txn<T>(fn: () => T): T {
  return db.transaction(fn).immediate();
}
function meta(key: string): string {
  return String(row('SELECT value FROM meta WHERE key=?', key)?.value);
}
function nowOf(p: Row): number {
  if (!Number.isSafeInteger(p.now)) throw new Error('CLOCK_REQUIRED');
  return p.now as number;
}
function checkLease(b: Row, p: Row, now: number): void {
  if (b.holder !== p.holder || b.epoch !== p.epoch || Number(b.leaseUntil) <= now) throw new Error('LEASE_EXPIRED_OR_FENCED');
}
function checkApproval(b: Row, now: number): Row {
  const a = row('SELECT * FROM approvals WHERE batchId=?', b.id);
  if (!a || Number(a.expiresAt) <= now) throw new Error('APPROVAL_REQUIRED_OR_EXPIRED');
  const q = row('SELECT * FROM quotes WHERE id=?', a.quoteId);
  if (!q) throw new Error('QUOTE_REQUIRED');
  const parsed = Quote.parse(JSON.parse(String(q.json)));
  if (parsed.reviewHash !== b.reviewHash || parsed.expiresAt <= now || parsed.exactness !== 'exact') throw new Error('QUOTE_STALE');
  if (approvalHash(String(b.reviewHash), String(q.hash), Number(a.expiresAt)) !== a.snapshotHash) throw new Error('APPROVAL_CHANGED');
  return q;
}
function checkHold(pool: string): void {
  if (row('SELECT * FROM holds WHERE scope IN (?,?)', 'global', pool)) throw new Error('OPERATION_HELD');
}

// Only after the old process has exited may a new owner open this worker. A
// SENDING record is never inferred NOT_SENT even when no receipt was recorded.
txn(() => {
  for (const a of all("SELECT * FROM attempts WHERE state='SENDING'")) {
    run("UPDATE attempts SET state='UNKNOWN',error='PROCESS_INTERRUPTED' WHERE id=?", a.id);
    event(batch(String(a.batchId)), 'attempt.unknown', { attemptId: a.id, code: 'PROCESS_INTERRUPTED' });
  }
  run("UPDATE meta SET value='STOPPED' WHERE key='dispatcher'");
});

const results = simulationResults(
  db,
  (batchId, type, payload) => event(batch(batchId), type, payload),
  (attemptId) => execute('terminal', { attemptId, state: 'SUCCEEDED' }),
);

function execute(method: string, p: Row): unknown {
  if (method.startsWith('analytics.')) return analyticsExecute(method, p as Parameters<typeof analyticsExecute>[1]);
  if (method.startsWith('custom.')) return customExecute(method, p);
  if (method.startsWith('episodes.')) return episodeExecute(method, p);
  if (method === 'workspace.saveProductionPlan') return plans.save(p);
  if (method === 'workspace.getProductionPlan') {
    return plans.read({ projectId: String(p.projectId), id: String(p.id) }, String(p.planId));
  }
  if (method === 'workspace.getChat' || method === 'workspace.finishTurn') {
    const chat = workspaceExecute(method, p) as { projectId: string; id: string };
    return { ...chat, productionPlans: plans.list(chat) };
  }
  if (method.startsWith('workspace.')) return workspaceExecute(method, p);
  if (method.startsWith('ai.')) return aiExecute(method, p);
  if (method.startsWith('video.')) return videoExecute(method, p);
  switch (method) {
    case 'create':
      return txn(() => {
        const r = Review.parse(p.review);
        const existing = row('SELECT * FROM origins WHERE projectId=? AND sourceEventId=?', r.projectId, p.sourceEventId);
        if (existing) {
          const b = batch(String(existing.batchId));
          if (b.reviewHash !== reviewHash({ ...r, batchId: String(b.id) })) throw new Error('SOURCE_EVENT_CONFLICT');
          return b;
        }
        run(
          'INSERT INTO batches(id,projectId,revision,reviewJson,reviewHash) VALUES(?,?,0,?,?)',
          r.batchId,
          r.projectId,
          JSON.stringify(r),
          reviewHash(r),
        );
        run('INSERT INTO origins VALUES(?,?,?,?)', randomUUID(), r.projectId, p.sourceEventId, r.batchId);
        const b = batch(r.batchId);
        event(b, 'batch.created', { sourceEventId: p.sourceEventId });
        return b;
      });
    case 'simulationResult.list':
      return results.list();
    case 'simulationResult.get':
      return results.find(String(p.projectId), String(p.batchId));
    case 'simulationResult.observe':
      return results.observe(p);
    case 'simulationResult.markSaved':
      return results.markSaved(p);
    case 'simulationResult.review':
      return results.review(p);
    case 'simulationResult.markArchived':
      return results.markArchived(p);
    case 'getBatch':
      return batch(String(p.batchId));
    case 'bySource':
      return (
        row(
          'SELECT b.* FROM batches b JOIN origins o ON o.batchId=b.id WHERE o.projectId=? AND o.sourceEventId=?',
          p.projectId,
          p.sourceEventId,
        ) ?? null
      );
    case 'eventHead':
      return { cursor: Number(row('SELECT COALESCE(MAX(sequence),0) AS n FROM events')?.n) };
    case 'projectCandidates': {
      const limit = Number(p.limit ?? 25),
        before = Number(p.before ?? Number.MAX_SAFE_INTEGER);
      if (
        typeof p.projectId !== 'string' ||
        !/^[a-zA-Z0-9_-]{1,128}$/.test(p.projectId) ||
        !Number.isSafeInteger(limit) ||
        limit < 1 ||
        limit > 100 ||
        !Number.isSafeInteger(before) ||
        before < 1
      )
        throw new Error('INVALID_CANDIDATE_QUERY');
      const rows = all(
        'SELECT b.rowid AS cursor,b.id,a.state FROM batches b LEFT JOIN attempts a ON a.batchId=b.id WHERE b.projectId=? AND b.rowid<? ORDER BY b.rowid DESC LIMIT ?',
        p.projectId,
        before,
        limit + 1,
      );
      const page = rows.slice(0, limit);
      return {
        candidates: page.map((r) => ({ batchId: r.id, generation: r.state ?? 'DRAFT' })),
        nextCursor: rows.length > limit ? Number(page.at(-1)?.cursor) : null,
      };
    }
    case 'confirmProductionPlan':
      return plans.confirm(p.confirmation, (plan, projectId) => {
        const batchId = 'batch-' + plan.id;
        const review: Review = {
          projectId,
          batchId,
          reviewId: 'rv-' + plan.id,
          creativeUnitId: 'unit-' + plan.sourceMessageId,
          prompt: plan.prompt,
          aspectRatio: plan.aspectRatio,
          durationSeconds: plan.durationSeconds,
          quantity: 1,
          route: simulationRoute,
          resources: plan.sources
            .filter((source) => source.kind === 'image')
            .map((source) => ({
              resourceId: source.id,
              assetId: source.id,
              version: 1,
              sha256: source.sha256,
              mediaKind: 'image',
              grantId: 'simulation-catalog-' + source.id,
            })),
        };
        execute('create', { review, sourceEventId: 'plan-' + plan.sourceMessageId });
        const now = nowOf(p);
        const quote = simulationQuote(review, plan.id, now);
        execute('requestQuote', { batchId, quoteRequestId: quote.quoteRequestId });
        execute('receiveQuote', { quote, now });
        return batchId;
      });
    case 'renewSimulationQuote':
      return txn(() => {
        const b = batch(String(p.batchId));
        if (b.projectId !== p.projectId || !plans.forBatch(String(b.id))) throw new Error('PLAN_BATCH_REQUIRED');
        if (row('SELECT id FROM attempts WHERE batchId=?', b.id)) throw new Error('ATTEMPT_ALREADY_EXISTS');
        const now = nowOf(p);
        const latest = row(
          'SELECT q.json FROM quotes q JOIN quote_requests r ON r.id=q.requestId WHERE r.batchId=? ORDER BY q.rowid DESC LIMIT 1',
          b.id,
        );
        const previous = latest ? Quote.parse(JSON.parse(String(latest.json))) : null;
        if (previous?.exactness === 'exact' && previous.reviewHash === b.reviewHash && previous.expiresAt > now) return previous;
        const quote = simulationQuote(Review.parse(JSON.parse(String(b.reviewJson))), randomUUID(), now);
        execute('requestQuote', { batchId: b.id, quoteRequestId: quote.quoteRequestId });
        execute('receiveQuote', { quote, now });
        return quote;
      });
    case 'describeBatch': {
      const b = batch(String(p.batchId));
      const q = row(
        'SELECT q.json FROM quotes q JOIN quote_requests r ON r.id=q.requestId WHERE r.batchId=? ORDER BY q.rowid DESC LIMIT 1',
        b.id,
      );
      return {
        batch: b,
        plan: plans.forBatch(String(b.id)),
        result: results.find(String(b.projectId), String(b.id)),
        review: JSON.parse(String(b.reviewJson)),
        quote: q ? JSON.parse(String(q.json)) : null,
        approval: row('SELECT snapshotHash,expiresAt FROM approvals WHERE batchId=?', b.id) ?? null,
        attempt: row('SELECT * FROM attempts WHERE batchId=?', b.id) ?? null,
        events: all('SELECT sequence,type,payload FROM events WHERE aggregateId=? ORDER BY sequence', b.id).map((e) => ({
          ...e,
          payload: JSON.parse(String(e.payload)),
        })),
      };
    }

    case 'list':
      return all(
        'SELECT b.*,a.id AS attemptId,a.state,a.providerTaskId,a.error FROM batches b LEFT JOIN attempts a ON a.batchId=b.id ORDER BY b.rowid DESC LIMIT ? OFFSET ?',
        Math.min(Number(p.limit ?? 100), 1000),
        Number(p.offset ?? 0),
      );
    case 'continue': {
      const ids = p.explicitRefs as string[];
      const rows = all('SELECT id,revision FROM batches WHERE projectId=?', p.projectId).filter(
        (b) => !ids.length || ids.includes(String(b.id)),
      );
      return { status: rows.length === 0 ? 'not_found' : rows.length === 1 ? 'bound' : 'needs_selection', candidates: rows };
    }
    case 'lease':
      return txn(() => {
        const b = batch(String(p.batchId)),
          now = nowOf(p);
        if (b.holder !== null && b.holder !== p.holder && Number(b.leaseUntil) > now) throw new Error('LEASE_BUSY');
        run('UPDATE batches SET holder=?,epoch=epoch+1,leaseUntil=? WHERE id=?', p.holder, now + 30000, b.id);
        return batch(String(b.id));
      });
    case 'requestQuote':
      return txn(() => {
        const b = batch(String(p.batchId));
        const old = row('SELECT * FROM quote_requests WHERE id=?', p.quoteRequestId);
        if (old) {
          if (old.batchId !== b.id || old.reviewHash !== b.reviewHash) throw new Error('COMMAND_CONFLICT');
          return old;
        }
        run("INSERT INTO quote_requests VALUES(?,?,?,'LOCAL_RECORDED')", p.quoteRequestId, b.id, b.reviewHash);
        event(b, 'quote.requested', { quoteRequestId: p.quoteRequestId });
        return row('SELECT * FROM quote_requests WHERE id=?', p.quoteRequestId);
      });
    case 'receiveQuote':
      return txn(() => {
        const q = Quote.parse(p.quote);
        const request = row('SELECT * FROM quote_requests WHERE id=?', q.quoteRequestId);
        if (!request) throw new Error('QUOTE_REQUEST_NOT_FOUND');
        const b = batch(String(request.batchId));
        const r = Review.parse(JSON.parse(String(b.reviewJson)));
        if (
          request.reviewHash !== q.reviewHash ||
          b.reviewHash !== q.reviewHash ||
          r.route.accountScope !== q.accountScope ||
          q.expiresAt <= nowOf(p)
        )
          throw new Error('QUOTE_RECEIPT_STALE');
        const old = row('SELECT * FROM quotes WHERE requestId=?', q.quoteRequestId);
        if (old) {
          if (old.hash !== quoteHash(q)) throw new Error('QUOTE_RECEIPT_CONFLICT');
          return old;
        }
        run('INSERT INTO quotes VALUES(?,?,?,?)', q.quoteId, q.quoteRequestId, JSON.stringify(q), quoteHash(q));
        run("UPDATE quote_requests SET status='RECEIVED' WHERE id=?", q.quoteRequestId);
        event(b, 'quote.received', { quoteId: q.quoteId });
        return row('SELECT * FROM quotes WHERE id=?', q.quoteId);
      });
    case 'challenge':
      return txn(() => {
        const b = batch(String(p.batchId));
        if (row('SELECT id FROM attempts WHERE batchId=?', b.id)) throw new Error('ATTEMPT_ALREADY_EXISTS');
        const q = row('SELECT * FROM quotes WHERE id=?', p.quoteId);
        if (!q) throw new Error('QUOTE_REQUIRED');
        const parsed = Quote.parse(JSON.parse(String(q.json)));
        if (parsed.exactness !== 'exact') throw new Error('QUOTE_NOT_EXACT');
        if (parsed.reviewHash !== b.reviewHash || parsed.expiresAt <= nowOf(p)) throw new Error('QUOTE_STALE');
        const expiresAt = parsed.expiresAt;
        const snapshotHash = approvalHash(String(b.reviewHash), String(q.hash), expiresAt);
        const nonce = randomUUID();
        run(
          'INSERT INTO nonces(nonce,batchId,quoteId,snapshotHash,expiresAt) VALUES(?,?,?,?,?)',
          nonce,
          b.id,
          q.id,
          snapshotHash,
          expiresAt,
        );
        return { nonce, snapshotHash, expiresAt, review: JSON.parse(String(b.reviewJson)), quote: parsed };
      });
    case 'approve':
      return txn(() => {
        const n = row('SELECT * FROM nonces WHERE nonce=?', p.nonce);
        if (
          !n ||
          (p.batchId !== undefined && n.batchId !== p.batchId) ||
          n.used !== 0 ||
          Number(n.expiresAt) <= nowOf(p) ||
          n.snapshotHash !== p.snapshotHash ||
          !verifyProof(data.approvalKey, String(p.nonce), String(p.snapshotHash), String(p.proof))
        )
          throw new Error('UNTRUSTED_APPROVAL');
        const b = batch(String(n.batchId)),
          q = row('SELECT * FROM quotes WHERE id=?', n.quoteId);
        if (!q || approvalHash(String(b.reviewHash), String(q.hash), Number(n.expiresAt)) !== n.snapshotHash)
          throw new Error('APPROVAL_CHANGED');
        run('UPDATE nonces SET used=1 WHERE nonce=?', p.nonce);
        run(
          'INSERT INTO approvals VALUES(?,?,?,?,?) ON CONFLICT(batchId) DO UPDATE SET quoteId=excluded.quoteId,snapshotHash=excluded.snapshotHash,expiresAt=excluded.expiresAt,nonce=excluded.nonce',
          n.batchId,
          n.quoteId,
          n.snapshotHash,
          n.expiresAt,
          n.nonce,
        );
        event(b, 'approval.recorded', { snapshotHash: n.snapshotHash });
        return { recorded: true };
      });
    case 'dispatcher':
      run("UPDATE meta SET value=? WHERE key='dispatcher'", p.running === true ? 'RUNNING' : 'STOPPED');
      return meta('dispatcher');
    case 'hold':
      return txn(() => {
        run('INSERT INTO holds VALUES(?,?) ON CONFLICT(scope) DO UPDATE SET reason=excluded.reason', p.scope, p.reason);
        run("UPDATE meta SET value=CAST(value AS INTEGER)+1 WHERE key='policyRevision'");
        return meta('policyRevision');
      });
    case 'prepare':
      return txn(() => {
        const b = batch(String(p.batchId)),
          now = nowOf(p);
        checkLease(b, p, now);
        const q = checkApproval(b, now);
        const r = Review.parse(JSON.parse(String(b.reviewJson)));
        checkHold(r.route.quotaPool);
        if (meta('dispatcher') !== 'RUNNING') throw new Error('DISPATCHER_STOPPED');
        const guard = row('SELECT * FROM unit_guards WHERE projectId=? AND creativeUnitId=?', r.projectId, r.creativeUnitId);
        if (guard) {
          const a = row('SELECT * FROM attempts WHERE id=?', guard.attemptId);
          if (a && a.id === p.attemptId && a.batchId === b.id) return a;
          throw new Error('PRODUCTION_UNIT_GUARDED');
        }
        const count = Number(
          row(
            "SELECT COUNT(*) AS n FROM attempts WHERE pool=? AND state IN ('PREPARED','SENDING','UNKNOWN','ACCEPTED','RUNNING')",
            r.route.quotaPool,
          )?.n,
        );
        if (count >= data.capacity) throw new Error('CAPACITY_RESERVED');
        run(
          "INSERT INTO attempts(id,intentId,batchId,creativeUnitId,projectId,pool,accountScope,region,provider,state,reviewHash,quoteHash,epoch,policyRevision) VALUES(?,?,?,?,?,?,?,?,?,'PREPARED',?,?,?,?)",
          p.attemptId,
          p.intentId,
          b.id,
          r.creativeUnitId,
          r.projectId,
          r.route.quotaPool,
          r.route.accountScope,
          r.route.region,
          r.route.provider,
          b.reviewHash,
          q.hash,
          p.epoch,
          Number(meta('policyRevision')),
        );
        run('INSERT INTO unit_guards VALUES(?,?,?)', r.projectId, r.creativeUnitId, p.attemptId);
        run("INSERT INTO outbox VALUES(?,'PREPARED')", p.attemptId);
        event(b, 'attempt.prepared', { attemptId: p.attemptId, intentId: p.intentId });
        return row('SELECT * FROM attempts WHERE id=?', p.attemptId);
      });
    case 'sending':
      return txn(() => {
        const a = row('SELECT * FROM attempts WHERE id=?', p.attemptId);
        if (!a || a.state !== 'PREPARED') throw new Error('ALREADY_SENT_OR_UNKNOWN');
        const b = batch(String(a.batchId));
        checkLease(b, p, nowOf(p));
        checkApproval(b, nowOf(p));
        checkHold(String(a.pool));
        if (meta('dispatcher') !== 'RUNNING') throw new Error('DISPATCHER_STOPPED');
        if (Number(meta('policyRevision')) !== a.policyRevision) throw new Error('POLICY_CHANGED');
        run("UPDATE attempts SET state='SENDING',epoch=? WHERE id=?", p.epoch, a.id);
        run("UPDATE outbox SET status='SENDING' WHERE attemptId=?", a.id);
        event(b, 'attempt.sending', { attemptId: a.id });
        return row('SELECT * FROM attempts WHERE id=?', a.id);
      });
    case 'unknown':
      return txn(() => {
        const a = row('SELECT * FROM attempts WHERE id=?', p.attemptId);
        if (!a) throw new Error('ATTEMPT_NOT_FOUND');
        if (a.state !== 'SENDING') return a;
        run("UPDATE attempts SET state='UNKNOWN',error=? WHERE id=?", p.code, a.id);
        event(batch(String(a.batchId)), 'attempt.unknown', { attemptId: a.id, code: p.code });
        return row('SELECT * FROM attempts WHERE id=?', a.id);
      });
    case 'receipt':
      return txn(() => {
        const a = row('SELECT * FROM attempts WHERE id=?', p.attemptId);
        if (!a) throw new Error('ATTEMPT_NOT_FOUND');
        if (a.accountScope !== p.accountScope || a.region !== p.region || a.provider !== p.provider)
          throw new Error('PROVIDER_IDENTITY_MISMATCH');
        if (a.providerTaskId && a.providerTaskId !== p.providerTaskId) throw new Error('RECEIPT_CONFLICT');
        if (!['SENDING', 'UNKNOWN'].includes(String(a.state))) {
          if (a.providerTaskId === p.providerTaskId) return a;
          throw new Error('RECEIPT_STATE_CONFLICT');
        }
        if (typeof p.providerTaskId !== 'string' || !p.providerTaskId) throw new Error('TASK_ID_REQUIRED');
        run("UPDATE attempts SET state='ACCEPTED',providerTaskId=?,error=NULL WHERE id=?", p.providerTaskId, a.id);
        run("UPDATE outbox SET status='ACCEPTED' WHERE attemptId=?", a.id);
        event(batch(String(a.batchId)), 'attempt.accepted', { attemptId: a.id, providerTaskId: p.providerTaskId });
        return row('SELECT * FROM attempts WHERE id=?', a.id);
      });
    case 'terminal':
      return txn(() => {
        const a = row('SELECT * FROM attempts WHERE id=?', p.attemptId);
        if (!a || !a.providerTaskId) throw new Error('ACCEPTANCE_EVIDENCE_REQUIRED');
        if (!['SUCCEEDED', 'FAILED_CONFIRMED', 'CANCELLED_CONFIRMED'].includes(String(p.state))) throw new Error('TERMINAL_STATE_INVALID');
        if (['SUCCEEDED', 'FAILED_CONFIRMED', 'CANCELLED_CONFIRMED'].includes(String(a.state))) {
          if (a.state !== p.state) throw new Error('TERMINAL_EVIDENCE_CONFLICT');
          return a;
        }
        run('UPDATE attempts SET state=? WHERE id=?', p.state, a.id);
        event(batch(String(a.batchId)), 'attempt.terminal', { attemptId: a.id, state: p.state });
        return row('SELECT * FROM attempts WHERE id=?', a.id);
      });
    case 'attempt':
      return row('SELECT * FROM attempts WHERE id=?', p.attemptId);
    case 'counters':
      return {
        dispatcher: meta('dispatcher'),
        cloudActive: Number(row("SELECT COUNT(*) AS n FROM attempts WHERE state IN ('ACCEPTED','RUNNING')")?.n),
        unknownReservations: Number(row("SELECT COUNT(*) AS n FROM attempts WHERE state IN ('SENDING','UNKNOWN')")?.n),
        preSendReservations: Number(row("SELECT COUNT(*) AS n FROM attempts WHERE state='PREPARED'")?.n),
        policyRevision: Number(meta('policyRevision')),
      };
    case 'events':
      return all('SELECT * FROM events WHERE sequence>? ORDER BY sequence LIMIT 1000', p.after ?? 0).map((e) => ({
        ...e,
        protocol: 'LumiDesign/v1',
        payload: JSON.parse(String(e.payload)),
      }));
    case 'shutdown':
      db.close();
      releaseOwner();
      return { closed: true };
    case 'integrity':
      return { integrity: db.pragma('integrity_check'), foreignKeys: db.pragma('foreign_key_check') };
    case 'transactionRollbackProbe':
      return txn(() => {
        run("INSERT INTO meta VALUES('rollbackProbe','uncommitted')");
        throw new Error('INJECTED_TX_FAILURE');
      });
    case 'hasRollbackProbe':
      return row("SELECT * FROM meta WHERE key='rollbackProbe'") ?? null;
    case 'snapshotHash':
      return hash('lumi.test.ledger', all('SELECT * FROM attempts ORDER BY id'));
    default:
      throw new Error('DB_COMMAND_DENIED');
  }
}
parentPort?.on('message', (message: { id: string; method: string; params: Row }) => {
  try {
    parentPort?.postMessage({ id: message.id, result: execute(message.method, message.params) });
  } catch (error) {
    parentPort?.postMessage({ id: message.id, error: error instanceof Error ? error.message : 'DB_ERROR' });
  }
});
parentPort?.postMessage({ ready: true });
