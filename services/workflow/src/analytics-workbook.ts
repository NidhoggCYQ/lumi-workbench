import * as XLSX from 'xlsx';
import { inflateRawSync } from 'node:zlib';
import {
  AnalysisOptions,
  metricFieldNames,
  retentionFieldNames,
  validDay,
  type Column,
  type MetricRow,
  type RatioUnit,
  type RetentionRow,
  type SourceField,
  type SourceKind,
} from '../../../packages/contracts/src/analytics.js';
import type { z } from 'zod';

const MAX_FILE = 8 * 1024 * 1024;
const MAX_ROWS = 5000;
const MAX_COLS = 100;
const MAX_EXPANDED = 64 * 1024 * 1024;
const ratioFields = ['completion2', 'completion5', 'completion', 'share'] as const;
const headerLabels: Record<SourceField, string[]> = {
  title: ['视频标题', '作品标题', '标题', '作品名称', '视频名称', '作品描述', '标题文案'],
  views: ['播放量', '累计播放量', '播放次数', '播放数', '总播放量', '播放'],
  completion2: ['2秒完播率', '2s完播率', '2秒播放率'],
  completion5: ['5秒完播率', '5s完播率', '5秒播放率'],
  completion: ['总完播率', '完播率'],
  share: ['转发率', '分享率'],
  watchSeconds: ['平均播放时长', '平均观看时长'],
  videoSeconds: ['视频时长', '作品时长'],
  postedDate: ['发布时间', '发布日期'],
  account: ['账号名称', '账号名', '账号', '发布账号', '抖音号名称', '抖音昵称', '账号昵称'],
  publisher: ['发布用户姓名', '发布用户', '发布人'],
  category: ['剧情种类', '视频种类', '剧情类型', '剧情类别', '剧情', '视频类型', '视频分类', '种类', '分类', '类型', '题材'],
  identity: ['作品id', '视频id', '作品链接', '视频链接'],
  observedPerSecond: ['逐秒留存环比逗号分隔', '逐秒留存环比'],
  benchmarkPerSecond: ['对标环比逗号分隔', '对标环比'],
  second: ['播放秒数', '秒数', '播放时间'],
  accountRatio: ['账号留存率', '逐秒留存率', '留存率'],
  benchmarkRatio: ['同类作品留存率', '对标留存率', '参考留存率'],
};

function decodeCsvText(data: Buffer): string {
  if (data.length >= 3 && data[0] === 0xef && data[1] === 0xbb && data[2] === 0xbf) {
    return data.subarray(3).toString('utf8');
  }
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(data);
  } catch {
    try {
      return new TextDecoder('gb18030').decode(data);
    } catch {
      return data.toString('utf8');
    }
  }
}

export function openCsvWorkbook(data: Buffer) {
  if (data.length === 0 || data.length > MAX_FILE) throw new Error('ANALYSIS_XLSX_LIMIT');
  const csv = decodeCsvText(data);
  try {
    const wb = XLSX.read(csv, { type: 'string', raw: false });
    const first = wb.SheetNames[0];
    if (!first) throw new Error('ANALYSIS_XLSX_INVALID');
    const ref = wb.Sheets[first]?.['!ref'];
    if (ref) {
      const bounds = XLSX.utils.decode_range(ref);
      if (bounds.e.r >= MAX_ROWS || bounds.e.c >= MAX_COLS) throw new Error('ANALYSIS_XLSX_LIMIT');
    }
    return wb;
  } catch (error) {
    if (error instanceof Error && error.message === 'ANALYSIS_XLSX_LIMIT') throw error;
    throw new Error('ANALYSIS_XLSX_INVALID');
  }
}

// Limit expanded size before SheetJS opens the workbook. Treat a damaged or ZIP64
// directory as an unsupported Excel file and never parse an arbitrary archive.
export function openWorkbook(data: Buffer) {
  if (data.length > MAX_FILE || data.length < 22 || data.readUInt32LE(0) !== 0x04034b50) throw new Error('ANALYSIS_XLSX_REQUIRED');
  let end = data.length - 22;
  while (
    end > Math.max(0, data.length - 65557) &&
    (data.readUInt32LE(end) !== 0x06054b50 || end + 22 + data.readUInt16LE(end + 20) !== data.length)
  )
    end--;
  if (data.readUInt32LE(end) !== 0x06054b50 || data.readUInt16LE(end + 4) || data.readUInt16LE(end + 6)) {
    throw new Error('ANALYSIS_XLSX_INVALID');
  }
  let ptr = data.readUInt32LE(end + 16);
  const count = data.readUInt16LE(end + 10);
  if (!count || count > 1000 || ptr + data.readUInt32LE(end + 12) !== end) throw new Error('ANALYSIS_XLSX_INVALID');
  const names = new Set<string>();
  let expanded = 0;
  for (let i = 0; i < count; i++) {
    if (ptr + 46 > end || data.readUInt32LE(ptr) !== 0x02014b50) throw new Error('ANALYSIS_XLSX_INVALID');
    const flag = data.readUInt16LE(ptr + 8),
      method = data.readUInt16LE(ptr + 10);
    const size = data.readUInt32LE(ptr + 24),
      compressed = data.readUInt32LE(ptr + 20);
    const filenameLength = data.readUInt16LE(ptr + 28);
    const next = ptr + 46 + filenameLength + data.readUInt16LE(ptr + 30) + data.readUInt16LE(ptr + 32);
    const offset = data.readUInt32LE(ptr + 42);
    expanded += size;
    if (
      flag & 1 ||
      ![0, 8].includes(method) ||
      expanded > MAX_EXPANDED ||
      compressed > MAX_FILE ||
      next > end ||
      offset + 30 > ptr ||
      data.readUInt32LE(offset) !== 0x04034b50
    ) {
      throw new Error('ANALYSIS_XLSX_LIMIT');
    }
    const name = data.toString('utf8', ptr + 46, ptr + 46 + filenameLength);
    if (names.has(name) || name.includes('vbaProject') || name.split('/').includes('..')) throw new Error('ANALYSIS_XLSX_INVALID');
    const start = offset + 30 + data.readUInt16LE(offset + 26) + data.readUInt16LE(offset + 28);
    if (start + compressed > ptr || data.readUInt16LE(offset + 8) !== method) throw new Error('ANALYSIS_XLSX_INVALID');
    try {
      const length =
        method === 0 ? compressed : inflateRawSync(data.subarray(start, start + compressed), { maxOutputLength: size || 1 }).length;
      if (length !== size) throw new Error('ANALYSIS_XLSX_INVALID');
    } catch {
      throw new Error('ANALYSIS_XLSX_INVALID');
    }
    names.add(name);
    ptr = next;
  }
  if (ptr !== end || !names.has('[Content_Types].xml') || !names.has('xl/workbook.xml')) throw new Error('ANALYSIS_XLSX_INVALID');
  try {
    const wb = XLSX.read(data, { type: 'buffer', cellNF: true, cellText: true, sheetStubs: true, bookVBA: false });
    if (wb.SheetNames.length < 1 || wb.SheetNames.length > 24) throw new Error('ANALYSIS_XLSX_LIMIT');
    for (const name of wb.SheetNames) {
      const ref = wb.Sheets[name]?.['!ref'];
      if (!ref) continue;
      const bounds = XLSX.utils.decode_range(ref);
      if (bounds.e.r >= MAX_ROWS || bounds.e.c >= MAX_COLS) throw new Error('ANALYSIS_XLSX_LIMIT');
    }
    return wb;
  } catch (error) {
    if (error instanceof Error && error.message === 'ANALYSIS_XLSX_LIMIT') throw error;
    throw new Error('ANALYSIS_XLSX_INVALID');
  }
}

type Cell = XLSX.CellObject | undefined;
const text = (cell: Cell) =>
  cell?.t === 'e'
    ? ''
    : String(cell?.w ?? cell?.v ?? '')
        .trim()
        .slice(0, 500);
const headerText = (value: string) =>
  value
    .toLowerCase()
    .replace(/[\s()（）:_：—-]/g, '')
    .replace(/秒钟/g, '秒')
    .replace(/秒$/, '');
const cellAt = (sheet: XLSX.WorkSheet, row: number, col: number): Cell => sheet[XLSX.utils.encode_cell({ r: row, c: col })];
export function workbookSheet(wb: XLSX.WorkBook, sheet: string, header: number, kind: SourceKind) {
  if (!wb.SheetNames.includes(sheet)) throw new Error('ANALYSIS_SHEET_INVALID');
  const data = wb.Sheets[sheet]!;
  const range = data['!ref'] ? XLSX.utils.decode_range(data['!ref']) : null;
  if (!range || header > range.e.r + 1) return { columns: [] as Column[], suggested: {}, sample: [] as string[][], lastRow: 0 };
  const columns = Array.from({ length: range.e.c + 1 }, (_, column) => ({
    id: 'c' + column,
    label: text(cellAt(data, header - 1, column)) || XLSX.utils.encode_col(column) + ' 列',
  }));
  const suggested = Object.fromEntries(
    (kind === 'metrics' ? metricFieldNames : retentionFieldNames).flatMap((field) => {
      const column = columns.find(({ label }) => headerLabels[field].some((alias) => headerText(alias) === headerText(label)));
      return column ? [[field, column.id]] : [];
    }),
  ) as Partial<Record<SourceField, string>>;
  const sample = Array.from({ length: Math.min(4, range.e.r + 1 - header) }, (_, offset) =>
    columns.map((_, col) => text(cellAt(data, header + offset, col))),
  );
  return { columns, suggested, sample, lastRow: range.e.r + 1 };
}

type RatioCell = { n: number; explicit: boolean };
function ratioCell(value: Cell): RatioCell | null {
  if (value?.t === 'e' || value?.v == null) return null;
  if (typeof value.v === 'number' && typeof value.w === 'string' && /%\s*$/.test(value.w)) return { n: value.v, explicit: true };
  const raw = String(value.v).trim().replace('％', '%');
  if (!raw || !/^[+-]?(?:\d+\.?\d*|\.\d+)\s*%?$/.test(raw)) return null;
  const explicit = raw.endsWith('%');
  return { n: explicit ? Number.parseFloat(raw) / 100 : Number(raw), explicit };
}
function ratio(cell: RatioCell | null, unit: Exclude<RatioUnit, 'auto'>): number | null {
  if (!cell) return null;
  const value = cell.explicit || unit === 'fraction' ? cell.n : cell.n / 100;
  return Number.isFinite(value) && value >= 0 && value <= 1 ? value : null;
}
function quantity(cell: Cell, duration = false) {
  if (cell?.v == null || cell.t === 'e' || typeof cell.v === 'boolean') return null;
  if (typeof cell.v === 'number') {
    const value = duration && /[hs]/i.test(String(cell.z ?? '')) ? cell.v * 86400 : cell.v;
    return Number.isFinite(value) && value >= 0 ? value : null;
  }
  const value = String(cell.v)
    .trim()
    .replace(/[,，\s]/g, '');
  if (duration && /^\d+(?::\d{1,2}){1,2}(?:\.\d+)?$/.test(value)) {
    return value.split(':').reduce((seconds, part) => seconds * 60 + Number(part), 0);
  }
  const match = /^(\d+(?:\.\d+)?)([万亿秒]?)$/.exec(value);
  if (!match) return null;
  return Number(match[1]) * (match[2] === '万' ? 1e4 : match[2] === '亿' ? 1e8 : 1);
}
function calendar(cell: Cell, date1904: boolean) {
  if (typeof cell?.v === 'number') {
    const info = XLSX.SSF.parse_date_code(cell.v, { date1904 });
    if (info) {
      const date = [info.y, String(info.m).padStart(2, '0'), String(info.d).padStart(2, '0')].join('-');
      return validDay(date) ? date : null;
    }
  }
  const raw = String(cell?.v ?? '');
  const match = /^(\d{4})[-/年](\d{1,2})[-/月](\d{1,2})(?:[日\sT]|$)/.exec(raw.trim());
  if (!match) return null;
  const date = match[1] + '-' + match[2]!.padStart(2, '0') + '-' + match[3]!.padStart(2, '0');
  return validDay(date) ? date : null;
}

export function previewWorkbook(wb: XLSX.WorkBook, kind: SourceKind, options: z.infer<typeof AnalysisOptions>) {
  const { sheet, header, mapping, unit } = options;
  const info = workbookSheet(wb, sheet, header, kind);
  const raw = wb.Sheets[sheet]!;
  const errors: string[] = [],
    warnings: string[] = [];
  const metrics: MetricRow[] = [],
    retention: RetentionRow[] = [];
  const requireFields: SourceField[] = kind === 'metrics' ? ['title', 'views'] : ['second', 'accountRatio'];
  if (requireFields.some((field) => !mapping[field]))
    errors.push(kind === 'metrics' ? '请映射视频标题和播放量列。' : '请映射播放秒数与账号留存率列。');
  const mapped = Object.values(mapping);
  if (mapped.some((col) => !info.columns.some((column) => column.id === col)) || new Set(mapped).size !== mapped.length) {
    errors.push('请为各字段选择有效且不同的列。');
  }
  if (!validDay(options.from) || !validDay(options.to) || options.from > options.to) errors.push('请填写有效的数据覆盖起止日期。');
  if (kind === 'retention' && options.approximate && !options.note) errors.push('近似留存数据需要填写来源说明。');
  if (errors.length) return { ...info, errors, warnings, metrics, retention };
  const get = (row: number, field: SourceField) => (mapping[field] ? cellAt(raw, row, Number(mapping[field]!.slice(1))) : undefined);
  const ratioCols: SourceField[] = kind === 'metrics' ? [...ratioFields] : ['accountRatio', 'benchmarkRatio'];
  const units = new Map<SourceField, Exclude<RatioUnit, 'auto'>>();
  for (const field of ratioCols) {
    if (!mapping[field]) continue;
    if (unit !== 'auto') {
      units.set(field, unit);
      continue;
    }
    const values = Array.from({ length: info.lastRow - header }, (_, i) => ratioCell(get(i + header, field))).filter(
      (entry) => entry && !entry.explicit && entry.n >= 0 && entry.n <= 100,
    );
    const hasLarge = values.some((entry) => entry!.n > 1);
    const hasFraction = values.some((entry) => entry!.n > 0 && entry!.n < 1);
    if (hasFraction || (!hasLarge && values.some((entry) => entry!.n === 1))) {
      errors.push('「' + headerLabels[field][0] + '」含 0 到 1 的普通数字，请明确选择小数或百分数口径。');
    }
    units.set(field, hasLarge ? 'percent' : 'fraction');
  }
  let blanks = 0,
    ignored = 0,
    invalid = 0,
    uncached = 0;
  const seenSeconds = new Set<number>();
  const readRatio = (row: number, field: SourceField) => {
    const cell = get(row, field);
    const value = ratio(ratioCell(cell), units.get(field) ?? 'fraction');
    if (text(cell) && value === null) {
      if (kind === 'retention') errors.push('第 ' + (row + 1) + ' 行的' + headerLabels[field][0] + '无效。');
      else invalid++;
    }
    return value;
  };
  function rawCurve(row: number, field: SourceField): (number | null)[] {
    const value = String(get(row, field)?.v ?? '').trim();
    if (!value) return [];
    const values = value.split(/[,，]/);
    if (values.length > 600) {
      warnings.push('第 ' + (row + 1) + ' 行逐秒环比超过 600 秒。');
      return [];
    }
    const chosen = unit === 'auto' ? (values.some((part) => !/%|％/.test(part) && Number(part) > 1) ? 'percent' : 'fraction') : unit;
    return values.map((value) => {
      const parsed = ratio(ratioCell({ t: 's', v: value }), chosen);
      if (value.trim() && parsed === null) invalid++;
      return parsed;
    });
  }
  for (let row = header; row < info.lastRow; row++) {
    const cells = info.columns.map((_, index) => cellAt(raw, row, index));
    uncached += cells.filter((cell) => cell?.f && cell.v == null).length;
    if (!cells.some((cell) => text(cell))) {
      blanks++;
      continue;
    }
    if (kind === 'retention') {
      const second = quantity(get(row, 'second'));
      if (second === null || !Number.isInteger(second) || second < 1 || second > 600 || seenSeconds.has(second)) {
        errors.push('第 ' + (row + 1) + ' 行秒数无效或重复。');
        continue;
      }
      seenSeconds.add(second);
      retention.push({ second, account: readRatio(row, 'accountRatio'), benchmark: readRatio(row, 'benchmarkRatio') });
      continue;
    }
    const title = text(get(row, 'title'));
    if (!title || /^(?:小计|合计|总计|汇总)$/.test(title)) {
      ignored++;
      continue;
    }
    const postedDateCell = get(row, 'postedDate');
    const postedDate = calendar(postedDateCell, !!wb.Workbook?.WBProps?.date1904);
    const views = quantity(get(row, 'views'));
    const watchSeconds = quantity(get(row, 'watchSeconds'), true);
    const videoSeconds = quantity(get(row, 'videoSeconds'), true);
    if (text(postedDateCell) && !postedDate) invalid++;
    if (text(get(row, 'views')) && views === null) invalid++;
    if (text(get(row, 'watchSeconds')) && watchSeconds === null) invalid++;
    if (text(get(row, 'videoSeconds')) && videoSeconds === null) invalid++;
    const categoryText = text(get(row, 'category'));
    metrics.push({
      sourceRow: row + 1,
      title,
      postedDate,
      account: text(get(row, 'account')),
      publisher: text(get(row, 'publisher')),
      ...(categoryText ? { category: categoryText } : {}),
      identity: text(get(row, 'identity')),
      values: {
        views,
        watchSeconds,
        videoSeconds,
        completion2: readRatio(row, 'completion2'),
        completion5: readRatio(row, 'completion5'),
        completion: readRatio(row, 'completion'),
        share: readRatio(row, 'share'),
      },
      fields: Object.fromEntries(info.columns.map((column, index) => [column.id, text(cells[index])])),
      observedPerSecond: rawCurve(row, 'observedPerSecond'),
      benchmarkPerSecond: rawCurve(row, 'benchmarkPerSecond'),
    });
  }
  if (blanks || ignored) warnings.push('跳过 ' + blanks + ' 行空白、' + ignored + ' 行无标题或汇总行。');
  if (invalid) warnings.push(invalid + ' 个无法识别的数值或日期按缺失显示。');
  if (uncached) warnings.push(uncached + ' 个无已保存结果的公式单元格按缺失显示。');
  if (kind === 'metrics' && !metrics.length) errors.push('所选范围内没有有效的视频明细。');
  if (kind === 'retention' && !retention.some((row) => row.account !== null)) errors.push('账号留存率至少需要一个有效数值。');
  retention.sort((a, b) => a.second - b.second);
  return { ...info, errors: errors.slice(0, 30), warnings: warnings.slice(0, 30), metrics, retention };
}
