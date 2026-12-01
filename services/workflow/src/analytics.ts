import { createHash, randomUUID } from 'node:crypto';
import { lstat, mkdir, writeFile, unlink } from 'node:fs/promises';
import path from 'node:path';
import * as XLSX from 'xlsx';
import {
  AnalysisOpen,
  AnalysisSheet,
  AnalysisOptions,
  AnalysisSave,
  AnalysisRecord,
  AnalysisExport,
  AnalysisReview,
  ProjectAnalysis,
  filterMetrics,
  pivot,
  summarize,
  metrics,
  metricNames,
  validDay,
  type Summary,
  type WorkbookData,
  type SourceKind,
} from '../../../packages/contracts/src/analytics.js';
import { FANYING_PROJECT_ID, GUGA_PROJECT_ID } from '../../../packages/contracts/src/project-library.js';
import { hash } from '../../../packages/domain/src/hash.js';
import type { Ledger } from './db/client.js';
import { openWorkbook, previewWorkbook, workbookSheet } from './analytics-workbook.js';
import { safeSegment } from './production/service.js';

type Preview = {
  id: string;
  sheet: string;
  from: string;
  to: string;
  approximate: boolean;
  note: string;
  content: ReturnType<typeof previewWorkbook>;
};
type Draft = {
  projectId: string;
  kind: SourceKind;
  name: string;
  bytes: Buffer;
  sheet: XLSX.WorkBook;
  digest: string;
  expires: number;
  preview?: Preview;
};
const day = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Shanghai', year: 'numeric', month: '2-digit', day: '2-digit' });

export function analyticsService(ledger: Ledger, desktopDir: string | null) {
  const drafts = new Map<string, Draft>();
  const saving = new Map<string, Promise<Summary>>();
  function draft(projectId: string, token: string) {
    const value = drafts.get(token);
    if (!value || value.projectId !== projectId || value.expires < Date.now()) throw new Error('ANALYSIS_PREVIEW_EXPIRED');
    return value;
  }
  async function directory(root: string) {
    if (!(await lstat(root)).isDirectory()) throw new Error('ANALYSIS_ROOT_UNAVAILABLE');
    return root;
  }
  async function rootFor(projectId: string) {
    const configured = await ledger.call<string | null>('analytics.root', { projectId });
    if (configured)
      return directory(configured).catch(() => {
        throw new Error('ANALYSIS_ROOT_UNAVAILABLE');
      });
    if (!desktopDir) throw new Error('ANALYSIS_ROOT_UNAVAILABLE');
    const project = await ledger.call<{ name: string }>('workspace.project', { projectId });
    const name = safeSegment(project.name, '创作项目');
    const suffix = projectId === GUGA_PROJECT_ID || projectId === FANYING_PROJECT_ID ? '' : '-' + projectId.slice(0, 8);
    const location = path.join(desktopDir, '数据分析-' + name + suffix);
    await mkdir(location, { recursive: true });
    await directory(location);
    return ledger.call<string>('analytics.setRoot', { projectId, root: location });
  }
  async function dayFolder(projectId: string) {
    const location = path.join(await rootFor(projectId), day.format(Date.now()));
    await mkdir(location, { recursive: true });
    return directory(location);
  }
  async function writeUnique(dir: string, stem: string, data: Uint8Array) {
    for (let n = 1; n <= 500; n++) {
      const target = path.join(dir, stem + (n === 1 ? '' : ' (' + n + ')') + '.xlsx');
      try {
        await writeFile(target, data, { flag: 'wx' });
        return target;
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error;
      }
    }
    throw new Error('ANALYSIS_STORAGE_CONFLICT');
  }
  async function persist(projectId: string, input: Draft, preview: Preview): Promise<Summary> {
    const existing = await ledger.call<WorkbookData | null>('analytics.load', { projectId, id: preview.id });
    if (existing) {
      const { columns: _columns, warnings: _warnings, metricRows: _metrics, retentionRows: _retention, ...summary } = existing;
      return summary;
    }
    const content = preview.content;
    const data = {
      id: preview.id,
      kind: input.kind,
      name: input.name,
      sheet: preview.sheet,
      copyPath: '',
      from: preview.from,
      to: preview.to,
      capturedAt: Date.now(),
      rowCount: content.metrics.length + content.retention.length,
      approximate: preview.approximate,
      note: preview.note,
      columns: content.columns,
      warnings: content.warnings,
      metricRows: content.metrics,
      retentionRows: content.retention,
    };
    if (Buffer.byteLength(JSON.stringify(data), 'utf8') > 20 * 1024 * 1024) throw new Error('ANALYSIS_XLSX_LIMIT');
    data.copyPath = await writeUnique(await dayFolder(projectId), safeSegment(path.parse(input.name).name, '分析数据'), input.bytes);
    try {
      return await ledger.call<Summary>('analytics.insert', { projectId, data });
    } catch (error) {
      await unlink(data.copyPath).catch(() => undefined);
      throw error;
    }
  }
  async function exportTable(input: ReturnType<typeof AnalysisExport.parse>) {
    const { projectId, id, query } = input;
    if ((query.from && !validDay(query.from)) || (query.to && !validDay(query.to)) || (query.from && query.to && query.from > query.to)) {
      throw new Error('ANALYSIS_DATE_INVALID');
    }
    const data = await ledger.call<WorkbookData | null>('analytics.load', { projectId, id });
    if (!data || data.kind !== 'metrics') throw new Error('ANALYSIS_RECORD_NOT_IN_PROJECT');
    const root = await rootFor(projectId);
    const folder = path.dirname(data.copyPath);
    if (path.dirname(folder) !== root || !(await lstat(data.copyPath)).isFile()) throw new Error('ANALYSIS_SOURCE_UNAVAILABLE');
    const rows = filterMetrics(data.metricRows, query);
    const groups = [query.group, query.subgroup]
      .filter(Boolean)
      .map(
        (field) =>
          data.columns.find((column) => column.id === field)?.label ??
          ({ account: '发布账号', publisher: '发布用户', postedDate: '发布日期' } as Record<string, string>)[field] ??
          field,
      );
    if (!groups.length) groups.push('范围');
    const list = pivot(rows, query).map((row) => [
      ...(row.labels.length ? row.labels : ['全部']),
      ...metricNames.map((name) => row.values[name]),
    ]);
    const total = summarize(rows);
    const table = XLSX.utils.aoa_to_sheet([
      [...groups, ...metricNames.map((metric) => metrics[metric].name)],
      ...list,
      ['总计', ...groups.slice(1).map(() => ''), ...metricNames.map((key) => total[key])],
    ]);
    for (const [index, key] of metricNames.entries()) {
      if (metrics[key].unit === 'count') continue;
      for (let line = 1; line < list.length + 2; line++) {
        const cell = table[XLSX.utils.encode_cell({ c: groups.length + index, r: line })] as XLSX.CellObject | undefined;
        if (cell?.t === 'n') cell.z = metrics[key].unit === 'ratio' ? '0.00%' : '0.00';
      }
    }
    const book = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(book, table, '指标汇总');
    XLSX.utils.book_append_sheet(
      book,
      XLSX.utils.aoa_to_sheet([
        ['原文件', data.name],
        ['工作表', data.sheet],
        ['数据覆盖', data.from + ' 至 ' + data.to],
        ['发布日期筛选', (query.from || '不限') + ' 至 ' + (query.to || '不限')],
        ['关键词', query.search],
        ['字段筛选', query.filterField, query.filterValues.join('、')],
        ['分组', groups.join(' / ')],
        ['排序', metrics[query.sort].name, query.descending ? '降序' : '升序'],
      ]),
      '来源与筛选',
    );
    return {
      path: await writeUnique(
        await directory(folder),
        '指标汇总',
        XLSX.write(book, { type: 'buffer', bookType: 'xlsx', compression: true }),
      ),
    };
  }
  return async (method: string, raw: unknown): Promise<unknown> => {
    switch (method) {
      case 'analysisOpen': {
        const { projectId, name, base64, kind } = AnalysisOpen.parse(raw);
        await ledger.call('workspace.project', { projectId });
        if (path.extname(name).toLowerCase() !== '.xlsx') throw new Error('ANALYSIS_XLSX_REQUIRED');
        const bytes = Buffer.from(base64, 'base64');
        const sheet = openWorkbook(bytes);
        while (drafts.size >= 3) drafts.delete(drafts.keys().next().value!);
        const token = randomUUID();
        drafts.set(token, {
          projectId,
          kind,
          name: path.basename(name),
          bytes,
          sheet,
          digest: createHash('sha256').update(bytes).digest('hex'),
          expires: Date.now() + 30 * 60 * 1000,
        });
        return { token, sheets: sheet.SheetNames };
      }
      case 'analysisSheet': {
        const input = AnalysisSheet.parse(raw);
        const value = draft(input.projectId, input.token);
        return workbookSheet(value.sheet, input.sheet, input.header, value.kind);
      }
      case 'analysisPreview': {
        const input = AnalysisOptions.parse(raw);
        const value = draft(input.projectId, input.token);
        const content = previewWorkbook(value.sheet, value.kind, input);
        const { projectId: _id, token: _token, ...selection } = input;
        const id = hash('lumi.analysis.import.v1', { ...selection, document: value.digest, kind: value.kind });
        value.preview = {
          id,
          sheet: input.sheet,
          from: input.from,
          to: input.to,
          approximate: value.kind === 'retention' && input.approximate,
          note: input.note,
          content,
        };
        return {
          id,
          warnings: content.warnings,
          errors: content.errors,
          rowCount: content.metrics.length + content.retention.length,
          sample: content.metrics.slice(0, 5).map((row) => ({ title: row.title, views: row.values.views, postedDate: row.postedDate })),
          retention: content.retention,
        };
      }
      case 'analysisSave': {
        const { projectId, token, preview } = AnalysisSave.parse(raw);
        const input = draft(projectId, token);
        if (input.preview?.id !== preview || input.preview.content.errors.length) throw new Error('ANALYSIS_PREVIEW_REQUIRED');
        const key = projectId + ':' + preview;
        const existing = saving.get(key);
        if (existing) return existing;
        const savingNow = persist(projectId, input, input.preview).finally(() => saving.delete(key));
        saving.set(key, savingNow);
        return savingNow;
      }
      case 'analysisList':
        return ledger.call('analytics.list', ProjectAnalysis.parse(raw));
      case 'analysisLoad':
        return ledger.call('analytics.load', AnalysisRecord.parse(raw));
      case 'analysisHighlights':
        return ledger.call('analytics.highlights', ProjectAnalysis.parse(raw));
      case 'analysisOpenLink': {
        const value = await ledger.call<string>('analytics.highlightLink', AnalysisRecord.parse(raw));
        const url = new URL(value);
        if (url.protocol !== 'https:' || url.username || url.password) throw new Error('ANALYSIS_VIDEO_LINK_INVALID');
        return { url: url.href };
      }
      case 'analysisReview':
        return ledger.call('analytics.review', AnalysisReview.parse(raw));
      case 'analysisExport':
        return exportTable(AnalysisExport.parse(raw));
      case 'analysisTemplate': {
        const { projectId } = ProjectAnalysis.parse(raw);
        const book = XLSX.utils.book_new();
        XLSX.utils.book_append_sheet(book, XLSX.utils.aoa_to_sheet([['播放秒数', '账号留存率', '同类作品留存率']]), '逐秒留存');
        return {
          path: await writeUnique(await dayFolder(projectId), '逐秒留存模板', XLSX.write(book, { type: 'buffer', bookType: 'xlsx' })),
        };
      }
      default:
        throw new Error('ANALYSIS_METHOD_UNKNOWN');
    }
  };
}
