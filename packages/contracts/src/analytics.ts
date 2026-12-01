import { z } from 'zod';
import { WorkspaceId } from './workspace.js';

export const metrics = {
  count: { name: '视频数', unit: 'count' },
  total: { name: '播放合计', unit: 'count' },
  views: { name: '平均播放量', unit: 'count' },
  completion2: { name: '2秒完播率', unit: 'ratio' },
  completion5: { name: '5秒完播率', unit: 'ratio' },
  completion: { name: '总完播率', unit: 'ratio' },
  share: { name: '转发率', unit: 'ratio' },
  watchSeconds: { name: '平均播放时长', unit: 'seconds' },
  videoSeconds: { name: '平均视频时长', unit: 'seconds' },
} as const;
export type Metric = keyof typeof metrics;
export const metricNames = Object.keys(metrics) as Metric[];
export const metricFieldNames = [
  'title',
  'views',
  'completion2',
  'completion5',
  'completion',
  'share',
  'watchSeconds',
  'videoSeconds',
  'postedDate',
  'account',
  'publisher',
  'identity',
  'observedPerSecond',
  'benchmarkPerSecond',
] as const;
export const retentionFieldNames = ['second', 'accountRatio', 'benchmarkRatio'] as const;
export type MetricField = (typeof metricFieldNames)[number];
export type RetentionField = (typeof retentionFieldNames)[number];
export type SourceField = MetricField | RetentionField;
export type RatioUnit = 'auto' | 'fraction' | 'percent';
export type Column = { id: string; label: string };
export type MetricRow = {
  sourceRow: number;
  title: string;
  postedDate: string | null;
  account: string;
  publisher: string;
  identity: string;
  values: Record<Exclude<Metric, 'count' | 'total'>, number | null>;
  fields: Record<string, string>;
  observedPerSecond: (number | null)[];
  benchmarkPerSecond: (number | null)[];
};
export type RetentionRow = { second: number; account: number | null; benchmark: number | null };
export type SourceKind = 'metrics' | 'retention';
export type Summary = {
  id: string;
  kind: SourceKind;
  name: string;
  sheet: string;
  copyPath: string;
  from: string;
  to: string;
  capturedAt: number;
  rowCount: number;
  approximate: boolean;
  note: string;
};
export type MetricSummary = Record<Metric, number | null>;
export type WorkbookData = Summary & {
  columns: Column[];
  warnings: string[];
  metricRows: MetricRow[];
  retentionRows: RetentionRow[];
};
export type Highlight = {
  id: string;
  row: MetricRow;
  sourceId: string;
  sourceName: string;
  copyPath: string;
  latestViews: number;
  peakViews: number;
  observedDate: string;
  review: { subject: string; content: string; action: string; reason: string; evidence: string; reuse: string } | null;
};
export const ProjectAnalysis = z.strictObject({ projectId: WorkspaceId });
const Token = z.uuid();
const DateText = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
export const validDay = (value: string): boolean => {
  const parsed = new Date(value + 'T00:00:00.000Z');
  return Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
};
export const AnalysisOpen = ProjectAnalysis.extend({
  kind: z.enum(['metrics', 'retention']),
  name: z.string().min(1).max(180),
  base64: z
    .string()
    .min(1)
    .max(Math.ceil((8 * 1024 * 1024) / 3) * 4),
});
export const AnalysisSheet = ProjectAnalysis.extend({
  token: Token,
  sheet: z.string().min(1).max(64),
  header: z.number().int().min(1).max(5000),
});
export const AnalysisOptions = AnalysisSheet.extend({
  mapping: z.partialRecord(z.enum([...metricFieldNames, ...retentionFieldNames]), z.string().regex(/^c\d{1,3}$/)),
  unit: z.enum(['auto', 'fraction', 'percent']),
  from: DateText,
  to: DateText,
  approximate: z.boolean(),
  note: z.string().trim().max(500),
});
export const AnalysisSave = ProjectAnalysis.extend({ token: Token, preview: z.string().regex(/^[a-f0-9]{64}$/) });
export const AnalysisRecord = ProjectAnalysis.extend({ id: z.string().regex(/^[a-f0-9]{64}$/) });
const Field = z.string().max(80);
export const AnalysisQuery = z.strictObject({
  from: z.union([DateText, z.literal('')]),
  to: z.union([DateText, z.literal('')]),
  search: z.string().max(150),
  group: Field,
  subgroup: Field,
  filterField: Field,
  filterValues: z.array(z.string().max(500)).max(200),
  sort: z.enum(metricNames),
  descending: z.boolean(),
});
export type AnalysisQuery = z.infer<typeof AnalysisQuery>;
export const AnalysisExport = AnalysisRecord.extend({ query: AnalysisQuery });
export const AnalysisReview = AnalysisRecord.extend({
  review: z.strictObject({
    subject: z.string().trim().max(500),
    content: z.string().trim().max(2000),
    action: z.string().trim().max(1200),
    reason: z.string().trim().max(1200),
    evidence: z.string().trim().max(1200),
    reuse: z.string().trim().max(1200),
  }),
});

export const blankQuery: AnalysisQuery = {
  from: '',
  to: '',
  search: '',
  group: '',
  subgroup: '',
  filterField: '',
  filterValues: [],
  sort: 'total',
  descending: true,
};
export function metricValue(row: MetricRow, field: string): string {
  if (field === 'postedDate') return row.postedDate ?? '';
  if (field === 'account') return row.account;
  if (field === 'publisher') return row.publisher;
  return row.fields[field] ?? '';
}
export function filterMetrics(rows: MetricRow[], query: AnalysisQuery) {
  const needle = query.search.trim().toLowerCase();
  return rows.filter(
    (row) =>
      (!query.from || (!!row.postedDate && row.postedDate >= query.from)) &&
      (!query.to || (!!row.postedDate && row.postedDate <= query.to)) &&
      (!query.filterField || !query.filterValues.length || query.filterValues.includes(metricValue(row, query.filterField))) &&
      (!needle || [row.title, ...Object.values(row.fields)].some((value) => value.toLowerCase().includes(needle))),
  );
}
export function summarize(rows: MetricRow[]): MetricSummary {
  const avg = (key: keyof MetricRow['values']) => {
    let sum = 0;
    let all = 0;
    for (const row of rows) {
      const value = row.values[key];
      if (value === null) continue;
      sum += value;
      all++;
    }
    return { sum, all };
  };
  const views = avg('views');
  const values = Object.fromEntries(
    metricNames
      .filter((key) => key !== 'count' && key !== 'total')
      .map((key) => {
        const value = avg(key);
        return [key, value.all ? value.sum / value.all : null];
      }),
  ) as MetricRow['values'];
  return { count: rows.length, total: views.all ? views.sum : null, ...values };
}
export function pivot(rows: MetricRow[], query: AnalysisQuery) {
  const groups = new Map<string, { labels: string[]; rows: MetricRow[] }>();
  for (const row of rows) {
    const labels = [query.group, query.subgroup].filter(Boolean).map((field) => metricValue(row, field) || '未填写');
    const key = JSON.stringify(labels);
    const group = groups.get(key) ?? { labels, rows: [] };
    groups.set(key, group);
    group.rows.push(row);
  }
  const displayed = [...groups.values()].map(({ labels, rows }) => ({ labels, values: summarize(rows) }));
  return displayed.sort((a, b) => {
    const left = a.values[query.sort],
      right = b.values[query.sort];
    if (left === right) return 0;
    if (left === null) return 1;
    if (right === null) return -1;
    return query.descending ? right - left : left - right;
  });
}
export const highlightLevels = [70_000, 200_000, 400_000, 700_000, 900_000] as const;
