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
  'category',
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
  category?: string;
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
  if (field === 'category') return row.category ?? '';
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

// ---------------- 报表整理、剧情归类与账号分流策略 ----------------

export const STRATEGY_SORT_MODES = ['score', 'median', 'hitRate', 'avg', 'total'] as const;
export type StrategySortMode = (typeof STRATEGY_SORT_MODES)[number];
export type CategorySource = 'manual' | 'sheet' | 'ledger' | 'keyword' | 'unclassified';

export const DEFAULT_PAUSED_ACCOUNT_NAMES = ['汐奈汐奈奈', '海履者1号', '凡事有应'] as const;

export const StrategySettingsSchema = z.strictObject({
  primaryRatio: z.number().min(0.3).max(0.95).default(0.7),
  maxPrimaryAccounts: z.number().int().min(1).max(6).default(3),
  minSamplesForPrimary: z.number().int().min(1).max(20).default(2),
  highViewThreshold: z.number().int().min(1000).max(1_000_000).default(10_000),
  sortBy: z.enum(STRATEGY_SORT_MODES).default('score'),
  pausedAccounts: z.array(z.string().trim().min(1).max(40)).max(50).default([...DEFAULT_PAUSED_ACCOUNT_NAMES]),
});
export type StrategySettings = z.infer<typeof StrategySettingsSchema>;

export const DEFAULT_STRATEGY_SETTINGS: StrategySettings = {
  primaryRatio: 0.7,
  maxPrimaryAccounts: 3,
  minSamplesForPrimary: 2,
  highViewThreshold: 10_000,
  sortBy: 'score',
  pausedAccounts: [...DEFAULT_PAUSED_ACCOUNT_NAMES],
};

export const AnalysisSaveStrategy = ProjectAnalysis.extend({
  settings: StrategySettingsSchema,
});
export const AnalysisSetCategory = ProjectAnalysis.extend({
  updates: z
    .array(
      z.strictObject({
        videoId: z.string().min(1).max(120),
        category: z.string().trim().max(40),
      }),
    )
    .min(1)
    .max(500),
});
export const AnalysisPlanInput = ProjectAnalysis.extend({
  counts: z.record(z.string().trim().min(1).max(40), z.number().int().min(0).max(200)).optional(),
  items: z
    .array(
      z.strictObject({
        id: z.string().max(80).optional(),
        title: z.string().trim().min(1).max(160),
        category: z.string().trim().min(1).max(40),
      }),
    )
    .max(200)
    .optional(),
});

export type AccountRef = { name: string; suffix: string };
export type LedgerJobCategoryHint = { title: string; publishTitle?: string | null; category: string };

export type CleanedMetricRecord = {
  videoId: string;
  title: string;
  account: string;
  accountSuffix: string;
  publisher: string;
  postedDate: string | null;
  identity: string;
  views: number | null;
  peakViews: number | null;
  completion2: number | null;
  completion5: number | null;
  completion: number | null;
  share: number | null;
  watchSeconds: number | null;
  videoSeconds: number | null;
  category: string;
  categorySource: CategorySource;
  sourceName: string;
  sourceId: string;
  observedDate: string;
};

export type AccountCategoryPerf = {
  category: string;
  account: string;
  suffix: string;
  paused: boolean;
  count: number;
  hitCount: number;
  hitRate: number;
  medianViews: number;
  avgViews: number;
  peakViews: number;
  totalViews: number;
  avgCompletion: number | null;
  avgCompletion5: number | null;
  score: number;
  role: 'primary' | 'explore' | 'paused';
  weight: number;
};

export type CategoryStrategySummary = {
  category: string;
  count: number;
  hitCount: number;
  hitRate: number;
  medianViews: number;
  avgViews: number;
  peakViews: number;
  avgCompletion: number | null;
  accountCount: number;
  suggestedContentShare: number;
  primaryRatio: number;
  exploreRatio: number;
  primaryAccounts: AccountCategoryPerf[];
  exploreAccounts: { account: string; suffix: string; count: number; medianViews: number; reason: string }[];
  rationale: string;
};

export type StrategyReport = {
  projectId: string;
  generatedAt: number;
  importCount: number;
  settings: StrategySettings;
  activeAccounts: AccountRef[];
  pausedAccounts: AccountRef[];
  summary: {
    totalVideos: number;
    classifiedVideos: number;
    unclassifiedVideos: number;
    accountCount: number;
    categoryCount: number;
    hitCount: number;
    hitRate: number;
    medianViews: number;
    avgViews: number;
  };
  categories: CategoryStrategySummary[];
  matrix: AccountCategoryPerf[];
  records: CleanedMetricRecord[];
  knownCategories: string[];
};

export type PublishAllocationItem = {
  index: number;
  id?: string;
  title: string;
  category: string;
  account: string;
  suffix: string;
  bucket: 'primary' | 'explore';
  reason: string;
};

export type PublishAllocationPlan = {
  totalVideos: number;
  primaryVideos: number;
  exploreVideos: number;
  byCategory: {
    category: string;
    total: number;
    primaryCount: number;
    exploreCount: number;
    distribution: { account: string; suffix: string; count: number; bucket: 'primary' | 'explore' }[];
  }[];
  byAccount: { account: string; suffix: string; total: number; primaryCount: number; exploreCount: number; categories: Record<string, number> }[];
  assignments: PublishAllocationItem[];
};

const CANONICAL_CATEGORIES = ['大型物体追', '开门出现东西', '奶茶整蛊', '咕嘎唱歌', '工具替换', '咕嘎捣乱'] as const;

const CATEGORY_ALIASES: [string, RegExp][] = [
  ['大型物体追', /^(?:大型物体追|巨物复原|压扁复原|巨物追|巨物|压扁|过桥)$/i],
  ['开门出现东西', /^(?:开门出现东西|开门涌出|推门涌出|开门|推门)$/i],
  ['奶茶整蛊', /^(?:奶茶整蛊|饮品加料|奶茶|饮品|整蛊奶茶)$/i],
  ['咕嘎唱歌', /^(?:咕嘎唱歌|音响反击|打扰学习|唱歌|噪音反击)$/i],
  ['工具替换', /^(?:工具替换|机械代替手作|替换工具|工具|大机器)$/i],
  ['咕嘎捣乱', /^(?:咕嘎捣乱|偷看电视|捣乱|搞破坏)$/i],
];

const CATEGORY_KEYWORDS: [string, RegExp][] = [
  ['大型物体追', /铁球|石磨|巨型|巨物|大球|圆球|滚筒|压扁|打气筒|吹飞|吹圆|追着|碾压|过桥/i],
  ['开门出现东西', /开门|推门|一进门|淹没|涌出|喷涌|满屋|客厅变|房间变|门外/i],
  ['奶茶整蛊', /奶茶|饮品|加料|吸管|苦瓜|芥末|辣椒|酱油|醋|递.*杯|喝.*口/i],
  ['咕嘎唱歌', /音响|喇叭|唱歌|话筒|吉他|吵到|写作业|画画|学习|作业.*撕|撕.*作业|打扰/i],
  ['工具替换', /压路机|挖掘机|电钻|雪球机|雪鸭|清扫车|扫地车|高压水枪|激光|除锈|剥蒜|摇树|割草|烘干|铲雪|机械|工具|干活|开这玩意/i],
  ['咕嘎捣乱', /捣乱|偷看电视|破坏|拆家|拆了/i],
];

export function normalizeStoryCategory(raw: string | null | undefined): string {
  const value = (raw ?? '').trim();
  if (!value || /^(?:未分类|无|空|null|none|-|—)$/i.test(value)) return '';
  for (const [canonical, pattern] of CATEGORY_ALIASES) {
    if (pattern.test(value)) return canonical;
  }
  return value;
}

export function inferCategoryFromTitle(title: string): string {
  const clean = title.trim();
  if (!clean) return '';
  for (const [canonical, pattern] of CATEGORY_KEYWORDS) {
    if (pattern.test(clean)) return canonical;
  }
  return '';
}

function normalizeMatchText(value: string): string {
  return value
    .replace(/#[^\s#]+/g, '')
    .replace(/[\s\p{P}\p{S}]+/gu, '')
    .toLowerCase();
}

export function resolveAccountIdentity(rawAccount: string, knownAccounts: readonly AccountRef[]): AccountRef {
  const trimmed = rawAccount.trim();
  if (!trimmed) return { name: '未知账号', suffix: '未知账号' };
  const lower = trimmed.toLowerCase();
  const exact = knownAccounts.find((a) => a.name.toLowerCase() === lower || a.suffix.toLowerCase() === lower);
  if (exact) return { name: exact.name, suffix: exact.suffix };
  const partial = knownAccounts.find(
    (a) =>
      a.name.toLowerCase().includes(lower) ||
      lower.includes(a.name.toLowerCase()) ||
      (a.suffix.length >= 2 && lower.includes(a.suffix.toLowerCase())),
  );
  if (partial) return { name: partial.name, suffix: partial.suffix };
  return { name: trimmed, suffix: trimmed };
}

function medianOf(nums: number[]): number {
  if (!nums.length) return 0;
  const sorted = [...nums].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1 ? sorted[mid]! : (sorted[mid - 1]! + sorted[mid]!) / 2;
}

function stableVideoKey(row: MetricRow, accountName: string, sourceId: string): string {
  const identity = row.identity.trim();
  if (identity) return 'id:' + identity.toLowerCase();
  const titleNorm = normalizeMatchText(row.title) || row.title.trim().toLowerCase();
  if (row.postedDate && accountName !== '未知账号') return `ak:${accountName.toLowerCase()}|${row.postedDate}|${titleNorm}`;
  if (accountName !== '未知账号') return `at:${accountName.toLowerCase()}|${titleNorm}`;
  return `src:${sourceId}:${row.sourceRow}`;
}

export function buildPublishingStrategy(params: {
  projectId: string;
  imports: WorkbookData[];
  accounts: readonly AccountRef[];
  jobHints?: readonly LedgerJobCategoryHint[];
  categoryOverrides?: Readonly<Record<string, string>> | undefined;
  settings?: Partial<StrategySettings> | undefined;
  now?: number | undefined;
}): StrategyReport {
  const settings = StrategySettingsSchema.parse({ ...DEFAULT_STRATEGY_SETTINGS, ...params.settings });
  const overrides = params.categoryOverrides ?? {};
  const jobHints = params.jobHints ?? [];

  // Build normalized lookup from ledger video_jobs (publishTitle & title -> category)
  const exactHint = new Map<string, string>();
  const hintEntries: { norm: string; category: string }[] = [];
  for (const hint of jobHints) {
    const cat = normalizeStoryCategory(hint.category);
    if (!cat) continue;
    for (const candidate of [hint.publishTitle, hint.title]) {
      if (!candidate) continue;
      const norm = normalizeMatchText(candidate);
      if (norm.length >= 3) {
        if (!exactHint.has(norm)) exactHint.set(norm, cat);
        hintEntries.push({ norm, category: cat });
      }
    }
  }

  // Merge and deduplicate across all imported metrics workbooks (newest observedDate wins latest values; peakViews tracks max).
  const sortedImports = [...params.imports]
    .filter((wb) => wb.kind === 'metrics')
    .sort((a, b) => a.to.localeCompare(b.to) || a.capturedAt - b.capturedAt);

  const deduped = new Map<string, CleanedMetricRecord>();
  for (const wb of sortedImports) {
    for (const row of wb.metricRows) {
      const acc = resolveAccountIdentity(row.account || row.publisher, params.accounts);
      const videoId = stableVideoKey(row, acc.name, wb.id);
      const existing = deduped.get(videoId);
      const sheetCat = normalizeStoryCategory(row.category);

      let category = '';
      let categorySource: CategorySource = 'unclassified';
      const manualCat = normalizeStoryCategory(overrides[videoId]);
      if (manualCat) {
        category = manualCat;
        categorySource = 'manual';
      } else if (sheetCat) {
        category = sheetCat;
        categorySource = 'sheet';
      } else if (existing && existing.category && existing.categorySource !== 'unclassified') {
        category = existing.category;
        categorySource = existing.categorySource;
      } else {
        const normTitle = normalizeMatchText(row.title);
        const byExact = normTitle ? exactHint.get(normTitle) : undefined;
        const bySub =
          byExact ??
          (normTitle.length >= 4
            ? hintEntries.find((h) => normTitle.includes(h.norm) || (h.norm.length >= 5 && h.norm.includes(normTitle)))?.category
            : undefined);
        if (bySub) {
          category = bySub;
          categorySource = 'ledger';
        } else {
          const byKw = inferCategoryFromTitle(row.title);
          if (byKw) {
            category = byKw;
            categorySource = 'keyword';
          }
        }
      }

      const incomingViews = row.values.views;
      const peakViews =
        existing?.peakViews != null && incomingViews != null
          ? Math.max(existing.peakViews, incomingViews)
          : (incomingViews ?? existing?.peakViews ?? null);
      const isNewer = !existing || wb.to >= existing.observedDate;

      const record: CleanedMetricRecord = isNewer
        ? {
            videoId,
            title: row.title,
            account: acc.name,
            accountSuffix: acc.suffix,
            publisher: row.publisher || existing?.publisher || '',
            postedDate: row.postedDate ?? existing?.postedDate ?? null,
            identity: row.identity || existing?.identity || '',
            views: incomingViews ?? existing?.views ?? null,
            peakViews,
            completion2: row.values.completion2 ?? existing?.completion2 ?? null,
            completion5: row.values.completion5 ?? existing?.completion5 ?? null,
            completion: row.values.completion ?? existing?.completion ?? null,
            share: row.values.share ?? existing?.share ?? null,
            watchSeconds: row.values.watchSeconds ?? existing?.watchSeconds ?? null,
            videoSeconds: row.values.videoSeconds ?? existing?.videoSeconds ?? null,
            category: category || '未分类',
            categorySource: category ? categorySource : 'unclassified',
            sourceName: wb.name,
            sourceId: wb.id,
            observedDate: wb.to,
          }
        : {
            ...existing,
            peakViews,
            ...(categorySource === 'manual' || (existing.categorySource === 'unclassified' && category)
              ? { category: category || '未分类', categorySource: category ? categorySource : 'unclassified' }
              : {}),
          };
      deduped.set(videoId, record);
    }
  }

  const records = [...deduped.values()].sort(
    (a, b) => (b.postedDate ?? '').localeCompare(a.postedDate ?? '') || (b.views ?? -1) - (a.views ?? -1),
  );

  // Build unified account directory (configured publish accounts + any extra accounts seen in imported reports)
  const accountMap = new Map<string, AccountRef>();
  for (const a of params.accounts) accountMap.set(a.name.toLowerCase(), { name: a.name, suffix: a.suffix });
  for (const r of records) {
    if (r.account !== '未知账号' && !accountMap.has(r.account.toLowerCase())) {
      accountMap.set(r.account.toLowerCase(), { name: r.account, suffix: r.accountSuffix });
    }
  }
  const pausedSet = new Set(
    settings.pausedAccounts.map((name) => resolveAccountIdentity(name, [...accountMap.values()]).name.toLowerCase()),
  );
  const allAccounts = [...accountMap.values()];
  const activeAccounts = allAccounts.filter((a) => !pausedSet.has(a.name.toLowerCase()));
  const pausedAccounts = allAccounts.filter((a) => pausedSet.has(a.name.toLowerCase()));

  // Compute global baseline for Bayesian smoothing
  const validRecords = records.filter((r) => r.views !== null);
  const globalViews = validRecords.map((r) => r.views!);
  const globalMedian = medianOf(globalViews);
  const globalAvg = globalViews.length ? globalViews.reduce((s, v) => s + v, 0) / globalViews.length : 0;
  const globalHits = validRecords.filter((r) => r.views! >= settings.highViewThreshold).length;
  const globalHitRate = validRecords.length ? globalHits / validRecords.length : 0;

  // Group records by category
  const byCat = new Map<string, CleanedMetricRecord[]>();
  for (const r of records) {
    const list = byCat.get(r.category) ?? [];
    list.push(r);
    byCat.set(r.category, list);
  }

  const matrix: AccountCategoryPerf[] = [];
  const categoryDrafts: { summary: CategoryStrategySummary; demandScore: number }[] = [];

  for (const [category, catRows] of byCat.entries()) {
    const catValid = catRows.filter((r) => r.views !== null);
    const catViews = catValid.map((r) => r.views!);
    const catHitCount = catValid.filter((r) => r.views! >= settings.highViewThreshold).length;
    const catHitRate = catValid.length ? catHitCount / catValid.length : 0;
    const catMedian = medianOf(catViews);
    const catAvg = catViews.length ? catViews.reduce((s, v) => s + v, 0) / catViews.length : 0;
    const catPeak = catViews.length ? Math.max(...catViews) : 0;
    const catCompletions = catRows.map((r) => r.completion).filter((v): v is number => v !== null);
    const catAvgComp = catCompletions.length ? catCompletions.reduce((s, v) => s + v, 0) / catCompletions.length : null;

    // Group by account inside this category
    const byAcc = new Map<string, CleanedMetricRecord[]>();
    for (const r of catRows) {
      if (r.account === '未知账号') continue;
      const list = byAcc.get(r.account) ?? [];
      list.push(r);
      byAcc.set(r.account, list);
    }

    const perfs: AccountCategoryPerf[] = [];
    for (const [account, accRows] of byAcc.entries()) {
      const valid = accRows.filter((r) => r.views !== null);
      const views = valid.map((r) => r.views!);
      const count = accRows.length;
      const hitCount = valid.filter((r) => r.views! >= settings.highViewThreshold).length;
      const hitRate = valid.length ? hitCount / valid.length : 0;
      const medianViews = medianOf(views);
      const avgViews = views.length ? views.reduce((s, v) => s + v, 0) / views.length : 0;
      const peakViews = views.length ? Math.max(...views) : 0;
      const totalViews = views.reduce((s, v) => s + v, 0);
      const comps = accRows.map((r) => r.completion).filter((v): v is number => v !== null);
      const comps5 = accRows.map((r) => r.completion5).filter((v): v is number => v !== null);
      const avgCompletion = comps.length ? comps.reduce((s, v) => s + v, 0) / comps.length : null;
      const avgCompletion5 = comps5.length ? comps5.reduce((s, v) => s + v, 0) / comps5.length : null;
      const paused = pausedSet.has(account.toLowerCase());

      // Composite traffic score: blends sample-smoothed hitRate, medianViews, and avgViews so
      // consistent multi-video high views (like 3/3 >10k) beat a single fluke.
      const priorWeight = Math.max(1, settings.minSamplesForPrimary - 0.5);
      const smoothedHitRate = (hitCount + priorWeight * catHitRate) / (Math.max(1, valid.length) + priorWeight);
      const smoothedMedian = (medianViews * valid.length + catMedian * priorWeight) / (valid.length + priorWeight);
      const smoothedAvg = (avgViews * valid.length + catAvg * priorWeight) / (valid.length + priorWeight);
      const sampleBoost = Math.min(1, valid.length / Math.max(1, settings.minSamplesForPrimary));
      const score = Math.round((smoothedMedian * 0.55 + smoothedAvg * 0.25 + smoothedHitRate * settings.highViewThreshold * 2.2) * (0.75 + 0.25 * sampleBoost));

      const ref = accountMap.get(account.toLowerCase()) ?? { name: account, suffix: accRows[0]?.accountSuffix ?? account };
      perfs.push({
        category,
        account: ref.name,
        suffix: ref.suffix,
        paused,
        count,
        hitCount,
        hitRate,
        medianViews: Math.round(medianViews),
        avgViews: Math.round(avgViews),
        peakViews: Math.round(peakViews),
        totalViews: Math.round(totalViews),
        avgCompletion,
        avgCompletion5,
        score,
        role: paused ? 'paused' : 'explore',
        weight: 0,
      });
    }

    const sortMetric = (a: AccountCategoryPerf) => {
      if (settings.sortBy === 'median') return a.medianViews;
      if (settings.sortBy === 'hitRate') return a.hitRate * 1e9 + a.medianViews;
      if (settings.sortBy === 'avg') return a.avgViews;
      if (settings.sortBy === 'total') return a.totalViews;
      return a.score;
    };
    perfs.sort((a, b) => sortMetric(b) - sortMetric(a) || b.count - a.count);

    // Select primary high-traffic accounts from active (non-paused) accounts
    const activePerfs = perfs.filter((p) => !p.paused);
    const eligible = activePerfs.filter((p) => p.count >= settings.minSamplesForPrimary);
    const pool = eligible.length ? eligible : activePerfs;
    // Prefer accounts performing above threshold or top performers in this category
    const maxPrimary = Math.min(settings.maxPrimaryAccounts, Math.max(1, Math.min(pool.length, activeAccounts.length > 1 ? activeAccounts.length - 1 : 1)));
    const primaryAccounts = category === '未分类' ? [] : pool.slice(0, maxPrimary);
    const primaryScoreSum = primaryAccounts.reduce((s, p) => s + Math.max(1, sortMetric(p)), 0);
    for (const p of primaryAccounts) {
      p.role = 'primary';
      p.weight = primaryScoreSum > 0 ? Number((Math.max(1, sortMetric(p)) / primaryScoreSum).toFixed(4)) : Number((1 / primaryAccounts.length).toFixed(4));
    }

    const primaryNames = new Set(primaryAccounts.map((p) => p.account.toLowerCase()));
    const perfByAcc = new Map(perfs.map((p) => [p.account.toLowerCase(), p]));
    const exploreAccounts = activeAccounts
      .filter((a) => !primaryNames.has(a.name.toLowerCase()))
      .map((a) => {
        const p = perfByAcc.get(a.name.toLowerCase());
        return {
          account: a.name,
          suffix: a.suffix,
          count: p?.count ?? 0,
          medianViews: p?.medianViews ?? 0,
          reason: !p ? '未测过该种类，优先留量探索' : p.count < settings.minSamplesForPrimary ? `仅 ${p.count} 条样本，继续测流量` : '常规留量轮换探索',
        };
      })
      .sort((a, b) => a.count - b.count || b.medianViews - a.medianViews);

    const thresholdLabel = settings.highViewThreshold === 10_000 ? '破万' : `≥${settings.highViewThreshold.toLocaleString('zh-CN')}`;
    const compText = catAvgComp !== null ? `，总完播 ${(catAvgComp * 100).toFixed(2)}%` : '';
    const primaryText = primaryAccounts.length
      ? `主力优先（${Math.round(settings.primaryRatio * 100)}%）：${primaryAccounts.map((p) => `${p.suffix}(${p.hitCount}/${p.count})`).join('、')}`
      : '暂无达标主力号，建议先多号均匀测试';
    const exploreText = exploreAccounts.length
      ? `；探索留量（${Math.round((1 - settings.primaryRatio) * 100)}%）：${exploreAccounts
          .slice(0, 4)
          .map((e) => e.suffix)
          .join('、')}${exploreAccounts.length > 4 ? ' 等' : ''}`
      : '';
    const rationale = `${category}在 ${byAcc.size} 个号上 ${catHitCount}/${catValid.length} ${thresholdLabel}，播放中位数 ${Math.round(catMedian).toLocaleString('zh-CN')}${compText}。${primaryText}${exploreText}。`;

    matrix.push(...perfs);
    const demandScore = category === '未分类' ? 0 : Math.max(1, catMedian * (0.4 + catHitRate));
    categoryDrafts.push({
      demandScore,
      summary: {
        category,
        count: catRows.length,
        hitCount: catHitCount,
        hitRate: catHitRate,
        medianViews: Math.round(catMedian),
        avgViews: Math.round(catAvg),
        peakViews: Math.round(catPeak),
        avgCompletion: catAvgComp,
        accountCount: byAcc.size,
        suggestedContentShare: 0,
        primaryRatio: primaryAccounts.length && exploreAccounts.length ? settings.primaryRatio : primaryAccounts.length ? 1 : 0,
        exploreRatio: primaryAccounts.length && exploreAccounts.length ? Number((1 - settings.primaryRatio).toFixed(2)) : exploreAccounts.length ? 1 : 0,
        primaryAccounts,
        exploreAccounts,
        rationale,
      },
    });
  }

  // Compute recommended content mix shares across classified categories (like director's 40%/30%/15%/15%)
  const totalDemand = categoryDrafts.reduce((s, d) => s + d.demandScore, 0);
  if (totalDemand > 0) {
    for (const d of categoryDrafts) {
      d.summary.suggestedContentShare = d.demandScore > 0 ? Number((d.demandScore / totalDemand).toFixed(2)) : 0;
    }
  }
  const categories = categoryDrafts
    .map((d) => d.summary)
    .sort((a, b) => (a.category === '未分类' ? 1 : b.category === '未分类' ? -1 : b.medianViews - a.medianViews || b.count - a.count));

  const knownCategories = [...new Set([...CANONICAL_CATEGORIES, ...categories.map((c) => c.category).filter((c) => c !== '未分类')])];

  return {
    projectId: params.projectId,
    generatedAt: params.now ?? Date.now(),
    importCount: sortedImports.length,
    settings,
    activeAccounts,
    pausedAccounts,
    summary: {
      totalVideos: records.length,
      classifiedVideos: records.filter((r) => r.category !== '未分类').length,
      unclassifiedVideos: records.filter((r) => r.category === '未分类').length,
      accountCount: new Set(records.map((r) => r.account).filter((a) => a !== '未知账号')).size,
      categoryCount: categories.filter((c) => c.category !== '未分类').length,
      hitCount: globalHits,
      hitRate: globalHitRate,
      medianViews: Math.round(globalMedian),
      avgViews: Math.round(globalAvg),
    },
    categories,
    matrix,
    records,
    knownCategories,
  };
}

function distributeByWeights(total: number, weights: number[]): number[] {
  if (total <= 0 || !weights.length) return weights.map(() => 0);
  const sum = weights.reduce((s, w) => s + Math.max(0, w), 0);
  const norm = sum > 0 ? weights.map((w) => Math.max(0, w) / sum) : weights.map(() => 1 / weights.length);
  const raw = norm.map((w) => w * total);
  const counts = raw.map((v) => Math.floor(v));
  let remain = total - counts.reduce((s, c) => s + c, 0);
  const order = raw.map((v, i) => ({ i, rem: v - counts[i]! })).sort((a, b) => b.rem - a.rem || a.i - b.i);
  for (let k = 0; k < remain; k++) counts[order[k % order.length]!.i]! += 1;
  return counts;
}

export function allocatePublishPlan(
  report: StrategyReport,
  input: {
    counts?: Record<string, number> | undefined;
    items?: { id?: string | undefined; title: string; category: string }[] | undefined;
  },
): PublishAllocationPlan {
  const queue: { id?: string | undefined; title: string; category: string }[] = [];
  if (input.items?.length) {
    for (const item of input.items) {
      queue.push({ ...item, category: normalizeStoryCategory(item.category) || item.category.trim() || '未分类' });
    }
  } else if (input.counts) {
    for (const [rawCat, count] of Object.entries(input.counts)) {
      const cat = normalizeStoryCategory(rawCat) || rawCat.trim();
      for (let i = 1; i <= count; i++) queue.push({ title: `${cat}-${i}`, category: cat });
    }
  }

  const byCatItems = new Map<string, { id?: string | undefined; title: string; category: string }[]>();
  for (const item of queue) {
    const list = byCatItems.get(item.category) ?? [];
    list.push(item);
    byCatItems.set(item.category, list);
  }

  const strategyByCat = new Map(report.categories.map((c) => [c.category, c]));
  const globalAccountLoad = new Map<string, number>();
  const activePool = report.activeAccounts.length ? report.activeAccounts : [{ name: '待配置账号', suffix: '待配置' }];
  const assignments: PublishAllocationItem[] = [];
  const byCategory: PublishAllocationPlan['byCategory'] = [];
  const accountSummary = new Map<
    string,
    { account: string; suffix: string; total: number; primaryCount: number; exploreCount: number; categories: Record<string, number> }
  >();

  let globalIndex = 1;
  for (const [category, items] of byCatItems.entries()) {
    const total = items.length;
    const catStrat = strategyByCat.get(category);
    const primaries = catStrat?.primaryAccounts ?? [];
    const explores = catStrat?.exploreAccounts.length
      ? catStrat.exploreAccounts
      : activePool
          .filter((a) => !primaries.some((p) => p.account.toLowerCase() === a.name.toLowerCase()))
          .map((a) => ({ account: a.name, suffix: a.suffix, count: 0, medianViews: 0, reason: '暂无该种类历史数据，均匀探索测流量' }));

    let primaryCount = 0;
    if (primaries.length && explores.length) {
      primaryCount = total === 1 ? 1 : Math.max(1, Math.min(total - 1, Math.round(total * report.settings.primaryRatio)));
    } else if (primaries.length) {
      primaryCount = total;
    }
    const exploreCount = total - primaryCount;

    const slots: { account: string; suffix: string; bucket: 'primary' | 'explore'; reason: string }[] = [];
    if (primaryCount > 0 && primaries.length) {
      const counts = distributeByWeights(
        primaryCount,
        primaries.map((p) => p.weight || p.score || 1),
      );
      primaries.forEach((p, idx) => {
        for (let k = 0; k < counts[idx]!; k++) {
          slots.push({
            account: p.account,
            suffix: p.suffix,
            bucket: 'primary',
            reason: `主力高流量号（${p.hitCount}/${p.count} 达标，中位播 ${p.medianViews.toLocaleString('zh-CN')}）`,
          });
        }
      });
    }
    if (exploreCount > 0) {
      const explorePool = explores.length
        ? explores
        : activePool.map((a) => ({ account: a.name, suffix: a.suffix, count: 0, medianViews: 0, reason: '均匀探索测流量' }));
      for (let k = 0; k < exploreCount; k++) {
        const picked = [...explorePool].sort(
          (a, b) =>
            (globalAccountLoad.get(a.account) ?? 0) - (globalAccountLoad.get(b.account) ?? 0) ||
            a.count - b.count ||
            b.medianViews - a.medianViews,
        )[0]!;
        globalAccountLoad.set(picked.account, (globalAccountLoad.get(picked.account) ?? 0) + 1);
        slots.push({
          account: picked.account,
          suffix: picked.suffix,
          bucket: 'explore',
          reason: picked.reason,
        });
      }
    }

    const distMap = new Map<string, { account: string; suffix: string; count: number; bucket: 'primary' | 'explore' }>();
    items.forEach((item, idx) => {
      const slot = slots[idx] ?? {
        account: activePool[idx % activePool.length]!.name,
        suffix: activePool[idx % activePool.length]!.suffix,
        bucket: 'explore' as const,
        reason: '兜底探索分配',
      };
      if (slot.bucket === 'primary') {
        globalAccountLoad.set(slot.account, (globalAccountLoad.get(slot.account) ?? 0) + 1);
      }
      assignments.push({
        index: globalIndex++,
        ...(item.id ? { id: item.id } : {}),
        title: item.title,
        category,
        account: slot.account,
        suffix: slot.suffix,
        bucket: slot.bucket,
        reason: slot.reason,
      });
      const distKey = `${slot.account}|${slot.bucket}`;
      const d = distMap.get(distKey) ?? { account: slot.account, suffix: slot.suffix, count: 0, bucket: slot.bucket };
      d.count += 1;
      distMap.set(distKey, d);

      const accStat = accountSummary.get(slot.account) ?? {
        account: slot.account,
        suffix: slot.suffix,
        total: 0,
        primaryCount: 0,
        exploreCount: 0,
        categories: {},
      };
      accStat.total += 1;
      if (slot.bucket === 'primary') accStat.primaryCount += 1;
      else accStat.exploreCount += 1;
      accStat.categories[category] = (accStat.categories[category] ?? 0) + 1;
      accountSummary.set(slot.account, accStat);
    });

    byCategory.push({
      category,
      total,
      primaryCount,
      exploreCount,
      distribution: [...distMap.values()].sort((a, b) => (a.bucket === b.bucket ? b.count - a.count : a.bucket === 'primary' ? -1 : 1)),
    });
  }

  return {
    totalVideos: assignments.length,
    primaryVideos: assignments.filter((a) => a.bucket === 'primary').length,
    exploreVideos: assignments.filter((a) => a.bucket === 'explore').length,
    byCategory,
    byAccount: [...accountSummary.values()].sort((a, b) => b.total - a.total),
    assignments,
  };
}
