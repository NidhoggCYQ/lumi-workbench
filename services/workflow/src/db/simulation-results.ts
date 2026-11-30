import type Database from 'better-sqlite3';
import {
  ArchiveSimulationResult,
  ReviewSimulationResult,
  SimulationReceipt,
  VideoMetadata,
  type SimulationResult,
} from '../../../../packages/contracts/src/simulation-result.js';
import { BatchScope } from '../../../../packages/contracts/src/workspace.js';

type Row = Omit<SimulationResult, 'metadata'> & { metadata: string | null };
type Params = Record<string, unknown>;
type RecordEvent = (batchId: string, type: string, payload: unknown) => void;
type FinishAttempt = (attemptId: string) => unknown;

export function simulationResults(db: Database.Database, record: RecordEvent, finish: FinishAttempt) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS simulation_results (
      batchId TEXT PRIMARY KEY REFERENCES batches(id),
      projectId TEXT NOT NULL REFERENCES workspace_projects(id),
      attemptId TEXT NOT NULL UNIQUE REFERENCES attempts(id),
      taskId TEXT NOT NULL,
      title TEXT NOT NULL,
      sha256 TEXT NOT NULL,
      bytes INTEGER NOT NULL,
      metadata TEXT,
      review TEXT NOT NULL DEFAULT 'NOT_CHECKED',
      reviewedAt INTEGER,
      archivedAt INTEGER
    );
  `);
  function fromRow(row: Row): SimulationResult {
    return { ...row, metadata: row.metadata ? VideoMetadata.parse(JSON.parse(row.metadata)) : null };
  }
  function find(projectId: string, batchId: string) {
    const row = db.prepare('SELECT * FROM simulation_results WHERE projectId=? AND batchId=?').get(projectId, batchId) as Row | undefined;
    return row ? fromRow(row) : null;
  }
  function list() {
    return (db.prepare('SELECT * FROM simulation_results ORDER BY rowid DESC').all() as Row[]).map(fromRow);
  }
  function requireSaved(projectId: string, batchId: string, sha256: string) {
    const result = find(projectId, batchId);
    if (!result?.metadata) throw new Error('SIMULATION_FILE_NOT_SAVED');
    if (result.sha256 !== sha256) throw new Error('SIMULATION_FILE_CHANGED');
    return result;
  }
  function observe(p: Params) {
    const scope = BatchScope.parse({ projectId: p.projectId, batchId: p.batchId });
    const receipt = SimulationReceipt.parse(p.receipt);
    return db
      .transaction(() => {
        const attempt = db
          .prepare('SELECT * FROM attempts WHERE id=? AND batchId=? AND projectId=?')
          .get(receipt.attemptId, scope.batchId, scope.projectId) as
          { provider: string; providerTaskId: string; accountScope: string; region: string; state: string } | undefined;
        if (
          !attempt ||
          attempt.provider !== 'fake' ||
          attempt.accountScope !== 'account-demo' ||
          attempt.region !== 'local' ||
          attempt.providerTaskId !== receipt.taskId ||
          !['ACCEPTED', 'RUNNING', 'SUCCEEDED'].includes(attempt.state)
        )
          throw new Error('SIMULATION_RECEIPT_MISMATCH');
        const prior = find(scope.projectId, scope.batchId);
        if (prior) {
          if (prior.sha256 !== receipt.sha256 || prior.bytes !== receipt.bytes || prior.taskId !== receipt.taskId) {
            throw new Error('SIMULATION_RECEIPT_CONFLICT');
          }
          return prior;
        }
        const title = typeof p.title === 'string' ? p.title.slice(0, 80) : '本地模拟测试片';
        finish(receipt.attemptId);
        db.prepare('INSERT INTO simulation_results(batchId,projectId,attemptId,taskId,title,sha256,bytes) VALUES(?,?,?,?,?,?,?)').run(
          scope.batchId,
          scope.projectId,
          receipt.attemptId,
          receipt.taskId,
          title,
          receipt.sha256,
          receipt.bytes,
        );
        record(scope.batchId, 'simulation.result.recorded', receipt);
        return find(scope.projectId, scope.batchId)!;
      })
      .immediate();
  }
  function markSaved(p: Params) {
    const scope = ArchiveSimulationResult.parse({ projectId: p.projectId, batchId: p.batchId, sha256: p.sha256 });
    const metadata = VideoMetadata.parse(p.metadata);
    return db
      .transaction(() => {
        const result = find(scope.projectId, scope.batchId);
        if (!result || result.sha256 !== scope.sha256) throw new Error('SIMULATION_RECEIPT_MISMATCH');
        if (!result.metadata) {
          db.prepare('UPDATE simulation_results SET metadata=? WHERE batchId=?').run(JSON.stringify(metadata), scope.batchId);
          record(scope.batchId, 'simulation.file.saved', { sha256: scope.sha256, bytes: result.bytes, ...metadata });
        }
        return find(scope.projectId, scope.batchId)!;
      })
      .immediate();
  }
  function review(p: Params) {
    const input = ReviewSimulationResult.parse(p);
    return db
      .transaction(() => {
        const saved = requireSaved(input.projectId, input.batchId, input.sha256);
        if (saved.archivedAt !== null) throw new Error('SIMULATION_ALREADY_ARCHIVED');
        if (input.decision === 'PASSED' && (!input.watched || (saved.metadata!.hasAudio && !input.listened))) {
          throw new Error('SIMULATION_MANUAL_REVIEW_REQUIRED');
        }
        if (saved.review === input.decision) return saved;
        db.prepare('UPDATE simulation_results SET review=?,reviewedAt=? WHERE batchId=?').run(input.decision, Date.now(), input.batchId);
        record(input.batchId, 'simulation.review.recorded', {
          sha256: input.sha256,
          decision: input.decision,
          watched: input.watched,
          listened: input.listened,
        });
        return find(input.projectId, input.batchId)!;
      })
      .immediate();
  }
  function markArchived(p: Params) {
    const input = ArchiveSimulationResult.parse(p);
    return db
      .transaction(() => {
        const saved = requireSaved(input.projectId, input.batchId, input.sha256);
        if (saved.review !== 'PASSED') throw new Error('SIMULATION_MANUAL_REVIEW_REQUIRED');
        if (saved.archivedAt === null) {
          db.prepare('UPDATE simulation_results SET archivedAt=? WHERE batchId=?').run(Date.now(), input.batchId);
          record(input.batchId, 'simulation.archive.saved', { sha256: input.sha256 });
        }
        return find(input.projectId, input.batchId)!;
      })
      .immediate();
  }
  return { find, list, observe, markSaved, review, markArchived };
}
