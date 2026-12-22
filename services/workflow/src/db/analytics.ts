import type Database from 'better-sqlite3';
import { hash } from '../../../../packages/domain/src/hash.js';
import type {
  Highlight,
  LedgerJobCategoryHint,
  StrategySettings,
  Summary,
  WorkbookData,
} from '../../../../packages/contracts/src/analytics.js';

type Params = {
  projectId: string;
  id?: string;
  data?: WorkbookData;
  root?: string;
  review?: Highlight['review'];
  updates?: { videoId: string; category: string }[];
  settings?: StrategySettings;
};
type Hot = Omit<Highlight, 'review'> & { review?: Highlight['review'] };

export function analyticsCommands(db: Database.Database, workspace: ReturnType<typeof import('./workspace.js').workspaceCommands>) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS analysis_roots (projectId TEXT PRIMARY KEY REFERENCES workspace_projects(id), directory TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS analysis_imports (
      projectId TEXT NOT NULL REFERENCES workspace_projects(id), id TEXT NOT NULL, capturedAt INTEGER NOT NULL,
      meta TEXT NOT NULL, data TEXT NOT NULL, PRIMARY KEY (projectId,id)
    );
    CREATE TABLE IF NOT EXISTS analysis_highlights (
      projectId TEXT NOT NULL REFERENCES workspace_projects(id), id TEXT NOT NULL, peakViews INTEGER NOT NULL,
      record TEXT NOT NULL, review TEXT, PRIMARY KEY (projectId,id)
    );
    CREATE TABLE IF NOT EXISTS analysis_category_overrides (
      projectId TEXT NOT NULL REFERENCES workspace_projects(id),
      videoId TEXT NOT NULL,
      category TEXT NOT NULL,
      updatedAt INTEGER NOT NULL,
      PRIMARY KEY (projectId, videoId)
    );
    CREATE TABLE IF NOT EXISTS analysis_strategy_settings (
      projectId TEXT PRIMARY KEY REFERENCES workspace_projects(id),
      json TEXT NOT NULL,
      updatedAt INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS analysis_import_times ON analysis_imports(projectId,capturedAt DESC);
    CREATE INDEX IF NOT EXISTS analysis_highlight_views ON analysis_highlights(projectId,peakViews DESC);
  `);
  const get = db.prepare('SELECT data FROM analysis_imports WHERE projectId=? AND id=?').pluck();
  const hot = db.prepare('SELECT record,review FROM analysis_highlights WHERE projectId=? AND id=?');
  const upsert = db.prepare(`INSERT INTO analysis_highlights VALUES(?,?,?,?,NULL)
    ON CONFLICT(projectId,id) DO UPDATE SET peakViews=excluded.peakViews,record=excluded.record`);
  const summarizeImport = ({
    columns: _columns,
    metricRows: _metrics,
    retentionRows: _retention,
    warnings: _warnings,
    ...meta
  }: WorkbookData) => meta;
  function save(projectId: string, data: WorkbookData) {
    if (get.get(projectId, data.id)) return summarizeImport(data);
    const meta: Summary = summarizeImport(data);
    db.prepare('INSERT INTO analysis_imports VALUES(?,?,?,?,?)').run(
      projectId,
      data.id,
      data.capturedAt,
      JSON.stringify(meta),
      JSON.stringify(data),
    );
    for (const row of data.metricRows) {
      const views = row.values.views;
      if (views === null) continue;
      const identity =
        row.identity ||
        (row.postedDate && (row.account || row.publisher)
          ? [row.account, row.publisher, row.postedDate, row.title.trim().toLowerCase()]
          : [data.id, row.sourceRow]);
      const id = hash('lumi.analysis.video.v1', identity);
      const previousValue = hot.get(projectId, id) as { record: string } | undefined;
      if (!previousValue && views < 70_000) continue;
      const previous = previousValue ? (JSON.parse(previousValue.record) as Hot) : null;
      const incoming = {
        id,
        row,
        sourceId: data.id,
        sourceName: data.name,
        copyPath: data.copyPath,
        latestViews: views,
        observedDate: data.to,
      };
      const record: Hot = {
        ...(previous && previous.observedDate > data.to ? previous : incoming),
        peakViews: Math.max(views, previous?.peakViews ?? 0),
      };
      upsert.run(projectId, id, record.peakViews, JSON.stringify(record));
    }
    return meta;
  }
  return (method: string, p: Params) => {
    workspace('workspace.project', { projectId: p.projectId });
    switch (method) {
      case 'analytics.root':
        return db.prepare('SELECT directory FROM analysis_roots WHERE projectId=?').pluck().get(p.projectId) ?? null;
      case 'analytics.setRoot':
        db.prepare('INSERT OR IGNORE INTO analysis_roots VALUES(?,?)').run(p.projectId, p.root);
        return db.prepare('SELECT directory FROM analysis_roots WHERE projectId=?').pluck().get(p.projectId);
      case 'analytics.list':
        return (
          db
            .prepare('SELECT meta FROM analysis_imports WHERE projectId=? ORDER BY capturedAt DESC,rowid DESC')
            .pluck()
            .all(p.projectId) as string[]
        ).map((row) => JSON.parse(row) as Summary);
      case 'analytics.load': {
        const data = get.get(p.projectId, p.id);
        return typeof data === 'string' ? (JSON.parse(data) as WorkbookData) : null;
      }
      case 'analytics.insert':
        return db.transaction(() => save(p.projectId, p.data!)).immediate();
      case 'analytics.highlights':
        return (
          db
            .prepare('SELECT record,review FROM analysis_highlights WHERE projectId=? ORDER BY peakViews DESC,rowid DESC')
            .all(p.projectId) as { record: string; review: string | null }[]
        ).map((row) => ({
          ...JSON.parse(row.record),
          review: row.review ? (JSON.parse(row.review) as Highlight['review']) : null,
        })) as Highlight[];
      case 'analytics.highlightLink': {
        const value = hot.get(p.projectId, p.id) as { record: string } | undefined;
        if (!value) throw new Error('ANALYSIS_RECORD_NOT_IN_PROJECT');
        return (JSON.parse(value.record) as Hot).row.identity;
      }
      case 'analytics.review': {
        const result = db
          .prepare('UPDATE analysis_highlights SET review=? WHERE projectId=? AND id=?')
          .run(JSON.stringify(p.review), p.projectId, p.id);
        if (!result.changes) throw new Error('ANALYSIS_RECORD_NOT_IN_PROJECT');
        return { saved: true };
      }
      case 'analytics.allMetrics': {
        const rows = db
          .prepare('SELECT data FROM analysis_imports WHERE projectId=? ORDER BY capturedAt ASC, rowid ASC')
          .pluck()
          .all(p.projectId) as string[];
        return rows.map((raw) => JSON.parse(raw) as WorkbookData).filter((wb) => wb.kind === 'metrics');
      }
      case 'analytics.jobCategories': {
        try {
          return db
            .prepare(
              "SELECT title, publishTitle, category FROM video_jobs WHERE projectId=? AND category IS NOT NULL AND category <> '' ORDER BY createdAt DESC LIMIT 5000",
            )
            .all(p.projectId) as LedgerJobCategoryHint[];
        } catch {
          return [] as LedgerJobCategoryHint[];
        }
      }
      case 'analytics.getOverrides': {
        const rows = db
          .prepare('SELECT videoId, category FROM analysis_category_overrides WHERE projectId=?')
          .all(p.projectId) as { videoId: string; category: string }[];
        return Object.fromEntries(rows.map((r) => [r.videoId, r.category]));
      }
      case 'analytics.setOverrides': {
        const now = Date.now();
        const del = db.prepare('DELETE FROM analysis_category_overrides WHERE projectId=? AND videoId=?');
        const up = db.prepare(
          'INSERT INTO analysis_category_overrides VALUES(?,?,?,?) ON CONFLICT(projectId,videoId) DO UPDATE SET category=excluded.category, updatedAt=excluded.updatedAt',
        );
        db.transaction(() => {
          for (const item of p.updates ?? []) {
            if (!item.category.trim()) del.run(p.projectId, item.videoId);
            else up.run(p.projectId, item.videoId, item.category.trim(), now);
          }
        }).immediate();
        return { saved: true };
      }
      case 'analytics.getStrategySettings': {
        const raw = db.prepare('SELECT json FROM analysis_strategy_settings WHERE projectId=?').pluck().get(p.projectId);
        return typeof raw === 'string' ? (JSON.parse(raw) as Partial<StrategySettings>) : null;
      }
      case 'analytics.saveStrategySettings': {
        db.prepare(
          'INSERT INTO analysis_strategy_settings VALUES(?,?,?) ON CONFLICT(projectId) DO UPDATE SET json=excluded.json, updatedAt=excluded.updatedAt',
        ).run(p.projectId, JSON.stringify(p.settings), Date.now());
        return { saved: true };
      }
      default:
        throw new Error('ANALYSIS_METHOD_UNKNOWN');
    }
  };
}
