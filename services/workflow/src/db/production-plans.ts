import type Database from 'better-sqlite3';
import { z } from 'zod';
import {
  ConfirmProductionPlan,
  PlanSource,
  ProductionPlanInput,
  type ProductionPlan,
} from '../../../../packages/contracts/src/production-plan.js';
import { WorkspaceId } from '../../../../packages/contracts/src/workspace.js';
import { planSources } from '../../../../packages/contracts/src/project-library.js';
import { hash } from '../../../../packages/domain/src/hash.js';

type Scope = { projectId: string; id: string };
type PlanRow = { id: string; planHash: string; batchId: string | null; body: string };
type SourceTurn = { assistantId: string; messageId: string; brief: string };

export function productionPlans(db: Database.Database) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS workspace_production_plans (
      id TEXT PRIMARY KEY,
      projectId TEXT NOT NULL REFERENCES workspace_projects(id),
      chatId TEXT NOT NULL REFERENCES workspace_chats(id),
      assistantId TEXT NOT NULL UNIQUE REFERENCES workspace_messages(id),
      sourceMessageId TEXT NOT NULL UNIQUE REFERENCES workspace_messages(id),
      planHash TEXT NOT NULL,
      body TEXT NOT NULL,
      batchId TEXT UNIQUE REFERENCES batches(id)
    );
    CREATE INDEX IF NOT EXISTS workspace_plans_by_chat ON workspace_production_plans(projectId,chatId);
  `);
  function hydrate(row: PlanRow): ProductionPlan {
    return { ...JSON.parse(row.body), id: row.id, planHash: row.planHash, batchId: row.batchId };
  }
  function list(scope: Scope): ProductionPlan[] {
    return (
      db
        .prepare('SELECT * FROM workspace_production_plans WHERE projectId=? AND chatId=? ORDER BY rowid')
        .all(scope.projectId, scope.id) as PlanRow[]
    ).map(hydrate);
  }
  function read(scope: Scope, planId: string): ProductionPlan {
    const row = db
      .prepare('SELECT * FROM workspace_production_plans WHERE id=? AND projectId=? AND chatId=?')
      .get(planId, scope.projectId, scope.id) as PlanRow | undefined;
    if (!row) throw new Error('PLAN_NOT_IN_CHAT');
    return hydrate(row);
  }
  function save(raw: Record<string, unknown>): ProductionPlan {
    return db
      .transaction(() => {
        const scope = { projectId: WorkspaceId.parse(raw.projectId), id: WorkspaceId.parse(raw.id) };
        const sessionId = WorkspaceId.parse(raw.sessionId);
        const proposed = ProductionPlanInput.parse(raw.plan);
        const expectedSources = planSources(scope.projectId, proposed.storyId);
        const sources = z.array(PlanSource).length(expectedSources.length).parse(raw.sources);
        if (sources.some((source, i) => source.id !== expectedSources[i])) throw new Error('PLAN_SOURCE_MISMATCH');
        const turn = db
          .prepare(
            `
        SELECT a.id AS assistantId, u.id AS messageId, u.body AS brief
        FROM workspace_messages a
        JOIN workspace_chats c ON c.id=a.chatId
        JOIN workspace_messages u ON u.rowid=(
          SELECT MAX(prior.rowid) FROM workspace_messages prior WHERE prior.chatId=a.chatId AND prior.rowid<a.rowid
        )
        WHERE c.projectId=? AND c.id=? AND c.sessionId=?
          AND a.id=? AND a.role='assistant' AND a.pending=1 AND u.role='user'
      `,
          )
          .get(scope.projectId, scope.id, sessionId, WorkspaceId.parse(raw.assistantId)) as SourceTurn | undefined;
        if (!turn) throw new Error('TURN_NOT_PENDING');
        const body = {
          ...proposed,
          assistantId: turn.assistantId,
          sourceMessageId: turn.messageId,
          brief: turn.brief,
          sources,
        };
        const planHash = hash('lumi.production-plan.v1', body);
        const prior = db.prepare('SELECT * FROM workspace_production_plans WHERE assistantId=?').get(turn.assistantId) as
          PlanRow | undefined;
        if (prior) {
          if (prior.planHash !== planHash) throw new Error('PLAN_SOURCE_ALREADY_USED');
          return hydrate(prior);
        }
        db.prepare(
          `INSERT INTO workspace_production_plans
        (id,projectId,chatId,assistantId,sourceMessageId,planHash,body) VALUES(?,?,?,?,?,?,?)`,
        ).run(turn.assistantId, scope.projectId, scope.id, turn.assistantId, turn.messageId, planHash, JSON.stringify(body));
        return read(scope, turn.assistantId);
      })
      .immediate();
  }
  function confirm(raw: unknown, buildBatch: (plan: ProductionPlan, projectId: string) => string) {
    const input = ConfirmProductionPlan.parse(raw);
    return db
      .transaction(() => {
        const plan = read(input, input.planId);
        if (input.planHash !== plan.planHash) throw new Error('PLAN_SNAPSHOT_CHANGED');
        if (plan.batchId) return { batchId: plan.batchId, alreadyConfirmed: true };
        const chat = db.prepare('SELECT bindingRevision FROM workspace_chats WHERE projectId=? AND id=?').get(input.projectId, input.id) as
          { bindingRevision: number } | undefined;
        if (chat?.bindingRevision !== input.expectedBindingRevision) throw new Error('BINDING_REVISION_CONFLICT');
        const batchId = buildBatch(plan, input.projectId);
        db.prepare('UPDATE workspace_production_plans SET batchId=? WHERE id=?').run(batchId, plan.id);
        db.prepare('UPDATE workspace_chats SET boundBatchId=?,bindingRevision=bindingRevision+1,updatedAt=? WHERE id=?').run(
          batchId,
          Date.now(),
          input.id,
        );
        return { batchId, alreadyConfirmed: false };
      })
      .immediate();
  }
  function forBatch(batchId: string): ProductionPlan | null {
    const row = db.prepare('SELECT * FROM workspace_production_plans WHERE batchId=?').get(batchId) as PlanRow | undefined;
    return row ? hydrate(row) : null;
  }
  return { list, read, save, confirm, forBatch };
}
