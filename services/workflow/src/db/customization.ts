import { createHash } from 'node:crypto';
import type Database from 'better-sqlite3';
import { FISHING_PROJECT_ID } from '../../../../packages/contracts/src/project-library.js';
import { fishingWorkflow } from '../../../../packages/contracts/src/fishing-workflow.js';
import { defaultWorkflowGraph, WorkflowGraph, type WorkflowMetrics } from '../../../../packages/contracts/src/workflow-graph.js';

function projectWorkflow(projectId: string) {
  return projectId === FISHING_PROJECT_ID ? fishingWorkflow() : defaultWorkflowGraph();
}

type Row = Record<string, unknown>;

const MAX_REVISIONS = 12;

export function customizationCommands(db: Database.Database) {
  db.exec(`
CREATE TABLE IF NOT EXISTS workflow_graphs(
  projectId TEXT PRIMARY KEY,
  graphJson TEXT NOT NULL,
  updatedAt INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS material_overrides(
  projectId TEXT NOT NULL,
  materialId TEXT NOT NULL,
  text TEXT NOT NULL,
  updatedAt INTEGER NOT NULL,
  PRIMARY KEY(projectId, materialId)
);
CREATE TABLE IF NOT EXISTS material_revisions(
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  projectId TEXT NOT NULL,
  materialId TEXT NOT NULL,
  text TEXT NOT NULL,
  note TEXT NOT NULL,
  createdAt INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_material_revisions_lookup
  ON material_revisions(projectId, materialId, id DESC);
`);

  function trimRevisions(projectId: string, materialId: string) {
    db.prepare(
      `DELETE FROM material_revisions
       WHERE projectId=? AND materialId=?
         AND id NOT IN (
           SELECT id FROM material_revisions
           WHERE projectId=? AND materialId=?
           ORDER BY id DESC LIMIT ?
         )`,
    ).run(projectId, materialId, projectId, materialId, MAX_REVISIONS);
  }

  function metricsFor(projectId: string): WorkflowMetrics {
    const quoteRows = db.prepare('SELECT id, itemsJson FROM video_quotes WHERE projectId=?').all(projectId) as {
      id: string;
      itemsJson: string;
    }[];
    const jobs = db.prepare('SELECT quoteId, itemNo, state, reviewStatus FROM video_jobs WHERE projectId=?').all(projectId) as {
      quoteId: string;
      itemNo: number;
      state: string;
      reviewStatus: string | null;
    }[];
    const closedRows = db
      .prepare(
        `SELECT c.quoteId, c.itemNo
         FROM video_quote_closed_drafts c
         JOIN video_quotes q ON q.id = c.quoteId
         WHERE q.projectId=?`,
      )
      .all(projectId) as {
      quoteId: string;
      itemNo: number;
    }[];
    const taken = new Set<string>();
    for (const job of jobs) taken.add(job.quoteId + ':' + job.itemNo);
    for (const closed of closedRows) taken.add(closed.quoteId + ':' + closed.itemNo);

    let pendingQuotes = 0;
    for (const quote of quoteRows) {
      try {
        const items = JSON.parse(quote.itemsJson) as { no: number }[];
        for (const item of items) {
          if (!taken.has(quote.id + ':' + item.no)) pendingQuotes++;
        }
      } catch {
        // Ignore malformed historical rows.
      }
    }
    const activeJobs = jobs.filter((job) =>
      ['APPROVED', 'SENDING', 'ACCEPTED', 'QUEUED', 'RUNNING', 'SUCCEEDED'].includes(job.state),
    ).length;
    const unknownJobs = jobs.filter((job) => job.state === 'UNKNOWN').length;
    const savedJobs = jobs.filter((job) => job.state === 'SAVED').length;
    const reviewedJobs = jobs.filter((job) => job.state === 'SAVED' && Boolean(job.reviewStatus)).length;
    return { pendingQuotes, activeJobs, unknownJobs, savedJobs, reviewedJobs };
  }

  return function execute(method: string, p: Row): unknown {
    switch (method) {
      case 'custom.getWorkflow': {
        const projectId = String(p.projectId);
        const row = db.prepare('SELECT graphJson, updatedAt FROM workflow_graphs WHERE projectId=?').get(projectId) as
          { graphJson: string; updatedAt: number } | undefined;
        let graph: WorkflowGraph = projectWorkflow(projectId);
        let customized = false;
        let updatedAt: number | null = null;
        if (row) {
          try {
            graph = WorkflowGraph.parse(JSON.parse(row.graphJson));
            customized = true;
            updatedAt = row.updatedAt;
          } catch {
            graph = projectWorkflow(projectId);
          }
        }
        return { projectId, graph, customized, updatedAt, metrics: metricsFor(projectId) };
      }

      case 'custom.saveWorkflow': {
        const projectId = String(p.projectId);
        const graph = WorkflowGraph.parse(p.graph);
        const now = Number(p.now);
        db.prepare(
          'INSERT INTO workflow_graphs(projectId,graphJson,updatedAt) VALUES(?,?,?) ON CONFLICT(projectId) DO UPDATE SET graphJson=excluded.graphJson,updatedAt=excluded.updatedAt',
        ).run(projectId, JSON.stringify(graph), now);
        return { projectId, graph, customized: true, updatedAt: now, metrics: metricsFor(projectId) };
      }

      case 'custom.resetWorkflow': {
        const projectId = String(p.projectId);
        db.prepare('DELETE FROM workflow_graphs WHERE projectId=?').run(projectId);
        return { projectId, graph: projectWorkflow(projectId), customized: false, updatedAt: null, metrics: metricsFor(projectId) };
      }

      case 'custom.listMaterialOverrides': {
        const projectId = typeof p.projectId === 'string' && p.projectId ? p.projectId : null;
        if (projectId) {
          return db.prepare('SELECT projectId, materialId, text, updatedAt FROM material_overrides WHERE projectId=?').all(projectId);
        }
        return db.prepare('SELECT projectId, materialId, text, updatedAt FROM material_overrides').all();
      }

      case 'custom.saveMaterialOverride': {
        const projectId = String(p.projectId);
        const materialId = String(p.materialId);
        const text = String(p.text);
        const note = typeof p.note === 'string' && p.note.trim() ? p.note.trim() : '手动保存';
        const now = Number(p.now);
        const previousText = typeof p.previousText === 'string' ? p.previousText : null;
        return db.transaction(() => {
          const existing = db
            .prepare('SELECT text FROM material_overrides WHERE projectId=? AND materialId=?')
            .get(projectId, materialId) as { text: string } | undefined;
          const count = Number(
            db.prepare('SELECT COUNT(*) FROM material_revisions WHERE projectId=? AND materialId=?').pluck().get(projectId, materialId),
          );
          if (count === 0 && previousText !== null && previousText !== text) {
            db.prepare('INSERT INTO material_revisions(projectId,materialId,text,note,createdAt) VALUES(?,?,?,?,?)').run(
              projectId,
              materialId,
              previousText,
              '修改前原版',
              now - 1,
            );
          }
          if (!existing || existing.text !== text) {
            db.prepare('INSERT INTO material_revisions(projectId,materialId,text,note,createdAt) VALUES(?,?,?,?,?)').run(
              projectId,
              materialId,
              text,
              note,
              now,
            );
            trimRevisions(projectId, materialId);
          }
          db.prepare(
            'INSERT INTO material_overrides(projectId,materialId,text,updatedAt) VALUES(?,?,?,?) ON CONFLICT(projectId,materialId) DO UPDATE SET text=excluded.text,updatedAt=excluded.updatedAt',
          ).run(projectId, materialId, text, now);
          return { projectId, materialId, text, updatedAt: now };
        })();
      }

      case 'custom.restoreMaterialRevision': {
        const projectId = String(p.projectId);
        const materialId = String(p.materialId);
        const revisionId = Number(p.revisionId);
        const now = Number(p.now);
        const rev = db
          .prepare('SELECT id, text, note FROM material_revisions WHERE id=? AND projectId=? AND materialId=?')
          .get(revisionId, projectId, materialId) as { id: number; text: string; note: string } | undefined;
        if (!rev) throw new Error('MATERIAL_REVISION_NOT_FOUND');
        return db.transaction(() => {
          db.prepare('INSERT INTO material_revisions(projectId,materialId,text,note,createdAt) VALUES(?,?,?,?,?)').run(
            projectId,
            materialId,
            rev.text,
            '回滚自版本 #' + rev.id,
            now,
          );
          trimRevisions(projectId, materialId);
          db.prepare(
            'INSERT INTO material_overrides(projectId,materialId,text,updatedAt) VALUES(?,?,?,?) ON CONFLICT(projectId,materialId) DO UPDATE SET text=excluded.text,updatedAt=excluded.updatedAt',
          ).run(projectId, materialId, rev.text, now);
          return { projectId, materialId, text: rev.text, updatedAt: now };
        })();
      }

      case 'custom.resetMaterialOverride': {
        const projectId = String(p.projectId);
        const materialId = String(p.materialId);
        const now = Number(p.now);
        return db.transaction(() => {
          const existing = db
            .prepare('SELECT text FROM material_overrides WHERE projectId=? AND materialId=?')
            .get(projectId, materialId) as { text: string } | undefined;
          if (existing) {
            db.prepare('INSERT INTO material_revisions(projectId,materialId,text,note,createdAt) VALUES(?,?,?,?,?)').run(
              projectId,
              materialId,
              existing.text,
              '恢复默认前备份',
              now,
            );
            trimRevisions(projectId, materialId);
          }
          db.prepare('DELETE FROM material_overrides WHERE projectId=? AND materialId=?').run(projectId, materialId);
          return { projectId, materialId, reset: true };
        })();
      }

      case 'custom.listMaterialRevisions': {
        const projectId = String(p.projectId);
        const materialId = String(p.materialId);
        const rows = db
          .prepare('SELECT id, text, note, createdAt FROM material_revisions WHERE projectId=? AND materialId=? ORDER BY id DESC LIMIT ?')
          .all(projectId, materialId, MAX_REVISIONS) as { id: number; text: string; note: string; createdAt: number }[];
        return rows.map((row) => {
          const bytes = Buffer.byteLength(row.text, 'utf8');
          const sha256 = createHash('sha256').update(row.text, 'utf8').digest('hex');
          return {
            id: row.id,
            note: row.note,
            bytes,
            version: sha256.slice(0, 12),
            createdAt: row.createdAt,
            preview: row.text.slice(0, 120).replace(/\s+/g, ' ').trim(),
          };
        });
      }

      default:
        throw new Error('CUSTOM_METHOD_UNKNOWN');
    }
  };
}
