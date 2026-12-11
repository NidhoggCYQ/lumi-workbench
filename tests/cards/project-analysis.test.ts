import { expect, test } from 'vitest';
import { existsSync, readFileSync } from 'node:fs';
import * as XLSX from 'xlsx';
import { analyticsService } from '../../services/workflow/src/analytics.js';
import { Ledger } from '../../services/workflow/src/db/client.js';
import { materialLibrary } from '../../services/workflow/src/materials.js';
import { blankQuery, type WorkbookData } from '../../packages/contracts/src/analytics.js';
import { FANYING_PROJECT_ID, GUGA_PROJECT_ID } from '../../packages/contracts/src/project-library.js';
import { fixture, workerFile } from '../helpers.js';

function workbook(rows: unknown[][]) {
  const book = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(book, XLSX.utils.aoa_to_sheet(rows), '数据');
  return (XLSX.write(book, { bookType: 'xlsx', type: 'buffer', compression: true }) as Buffer).toString('base64');
}

test('project libraries share the confirmed Guga image while isolating stories and project roles', async () => {
  const library = materialLibrary(process.cwd());
  expect(library.list(FANYING_PROJECT_ID).filter((entry) => entry.kind === 'story')).toHaveLength(6);
  expect(library.get('guga-singing', FANYING_PROJECT_ID).text).toContain('铠、蕾娜、逻华');
  expect(() => library.get('guga-singing', GUGA_PROJECT_ID)).toThrow('MATERIAL_NOT_FOUND');
  expect(
    library
      .list(FANYING_PROJECT_ID)
      .filter((entry) => entry.kind === 'image')
      .map(({ id }) => id),
  ).toEqual(['guga', 'kai', 'kai-views', 'leina', 'leina-views', 'luohua', 'luohua-views']);
  expect(library.get('guga', FANYING_PROJECT_ID).sha256).toBe(library.get('guga', GUGA_PROJECT_ID).sha256);
  expect(library.get('tool-replace', FANYING_PROJECT_ID).text).toContain('铠、蕾娜、逻华');
  expect(library.get('tool-replace', FANYING_PROJECT_ID).text).not.toContain('筋肉狗');
  expect(library.get('tool-replace', GUGA_PROJECT_ID).text).toContain('筋肉狗');
  expect(() => library.reference('muscle-dog', FANYING_PROJECT_ID)).toThrow('MATERIAL_NOT_FOUND');
  expect(() => library.reference('kai', GUGA_PROJECT_ID)).toThrow('MATERIAL_NOT_FOUND');
  const gugaPrompt = library.get('rule-video-prompt', GUGA_PROJECT_ID);
  const fanPrompt = library.get('rule-video-prompt', FANYING_PROJECT_ID);
  expect(gugaPrompt.text).toContain('真实素材引用');
  expect(fanPrompt.text).toContain('铠、蕾娜、逻华');
  expect(fanPrompt.text).not.toContain('筋肉狗');
  expect(fanPrompt.sha256).not.toBe(gugaPrompt.sha256);
  expect(library.get('rule-production', GUGA_PROJECT_ID).text).toContain('同一名28岁男性');
  expect(library.get('rule-production', FANYING_PROJECT_ID).text).toContain('# 凡应 · 制作要求');
  expect(() => library.get('rule-video-prompt', 'other-project')).toThrow('MATERIAL_NOT_FOUND');
  const f = fixture();
  const ledger = new Ledger(workerFile, f.path, f.key);
  try {
    await ledger.call('workspace.bootstrap');
    await ledger.call('workspace.bootstrap');
    const result = await ledger.call('workspace.summary');
    expect(result.projects.map(({ id, name }: { id: string; name: string }) => [id, name])).toEqual([
      [GUGA_PROJECT_ID, '咕嘎噜咪'],
      [FANYING_PROJECT_ID, '凡应'],
    ]);
  } finally {
    await ledger.close();
  }
});

test('Excel imports require a current preview, isolate projects, and keep peak rather than summed views', async () => {
  const f = fixture();
  const ledger = new Ledger(workerFile, f.path, f.key);
  try {
    await ledger.call('workspace.bootstrap');
    const call = analyticsService(ledger, f.dir);
    const projectId = FANYING_PROJECT_ID;
    const importMetrics = async (views: number, date: string) => {
      const { token } = (await call('analysisOpen', {
        projectId,
        kind: 'metrics',
        name: '作品.xlsx',
        base64: workbook([
          ['视频标题', '播放量', '作品ID', '5秒完播率', '发布时间', '账号名称'],
          ['凡应试片', views, 'video-001', 0.6, '2026-11-20', '账号甲'],
          ['凡应第二条', 0, 'video-002', '15%', '2026-11-21', '账号甲'],
          ['合计', views, '', '', '', ''],
        ]),
      })) as { token: string };
      const source = { projectId, token, sheet: '数据', header: 1 };
      const schema = (await call('analysisSheet', source)) as { suggested: object };
      await expect(call('analysisSheet', { ...source, projectId: GUGA_PROJECT_ID })).rejects.toThrow('ANALYSIS_PREVIEW_EXPIRED');
      const options = { ...source, mapping: schema.suggested, from: '2026-11-20', to: date, approximate: false, note: '' };
      const ambiguous = (await call('analysisPreview', { ...options, unit: 'auto' })) as { id: string; errors: string[] };
      expect(ambiguous.errors[0]).toContain('明确选择');
      await expect(call('analysisSave', { projectId, token, preview: ambiguous.id })).rejects.toThrow('ANALYSIS_PREVIEW_REQUIRED');
      const confirmed = (await call('analysisPreview', { ...options, unit: 'fraction' })) as { id: string; errors: string[] };
      expect(confirmed.errors).toEqual([]);
      const saved = (await call('analysisSave', { projectId, token, preview: confirmed.id })) as { id: string; copyPath: string };
      expect(await call('analysisSave', { projectId, token, preview: confirmed.id })).toMatchObject(saved);
      return saved;
    };
    const first = await importMetrics(250_000, '2026-11-25');
    const second = await importMetrics(80_000, '2026-11-28');
    expect(first.copyPath).not.toBe(second.copyPath);
    expect(existsSync(second.copyPath)).toBe(true);
    expect(await call('analysisLoad', { id: first.id, projectId: GUGA_PROJECT_ID })).toBeNull();
    const record = (await call('analysisLoad', { id: first.id, projectId })) as WorkbookData;
    expect(record.metricRows.map((row) => row.values.completion5)).toEqual([0.6, 0.15]);
    const highlights = (await call('analysisHighlights', { projectId })) as { id: string; latestViews: number; peakViews: number }[];
    expect(highlights).toHaveLength(1);
    expect(highlights[0]).toMatchObject({ latestViews: 80_000, peakViews: 250_000 });
    await call('analysisReview', {
      projectId,
      id: highlights[0]!.id,
      review: { subject: '换工具', content: '', action: '', reason: '', evidence: '', reuse: '' },
    });
    expect(await call('analysisHighlights', { projectId })).toMatchObject([{ review: { subject: '换工具' } }]);
    expect(await call('analysisHighlights', { projectId: GUGA_PROJECT_ID })).toEqual([]);
    const exported = (await call('analysisExport', { projectId, id: first.id, query: { ...blankQuery, group: 'account' } })) as {
      path: string;
    };
    const report = XLSX.read(readFileSync(exported.path), { cellNF: true });
    const totals = XLSX.utils.sheet_to_json(report.Sheets['指标汇总']!, { header: 1 });
    expect(totals).toContainEqual(expect.arrayContaining(['总计', 2, 250_000, 125_000]));
  } finally {
    await ledger.close();
  }
});

test('retention preview preserves missing seconds and actual zero values and rejects duplicates', async () => {
  const f = fixture();
  const ledger = new Ledger(workerFile, f.path, f.key);
  try {
    await ledger.call('workspace.bootstrap');
    const call = analyticsService(ledger, f.dir);
    const projectId = GUGA_PROJECT_ID;
    const preview = async (rows: unknown[][]) => {
      const { token } = (await call('analysisOpen', {
        projectId,
        kind: 'retention',
        name: '留存.xlsx',
        base64: workbook([['播放秒数', '账号留存率', '同类作品留存率'], ...rows]),
      })) as { token: string };
      return call('analysisPreview', {
        projectId,
        token,
        sheet: '数据',
        header: 1,
        mapping: { second: 'c0', accountRatio: 'c1', benchmarkRatio: 'c2' },
        unit: 'percent',
        from: '2026-11-20',
        to: '2026-11-21',
        approximate: true,
        note: '用户提供截图取点',
      });
    };
    expect(
      await preview([
        [1, 0, 40],
        [3, 0.6, null],
      ]),
    ).toMatchObject({
      errors: [],
      retention: [
        { second: 1, account: 0, benchmark: 0.4 },
        { second: 3, account: 0.006, benchmark: null },
      ],
    });
    expect(
      await preview([
        [1, 10, null],
        [1, 20, null],
      ]),
    ).toMatchObject({ errors: [expect.stringContaining('重复')] });
  } finally {
    await ledger.close();
  }
});
