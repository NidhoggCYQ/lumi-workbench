import { expect, test } from 'vitest';
import { existsSync, readFileSync } from 'node:fs';
import * as XLSX from 'xlsx';
import { analyticsService } from '../../services/workflow/src/analytics.js';
import { Ledger } from '../../services/workflow/src/db/client.js';
import { materialLibrary } from '../../services/workflow/src/materials.js';
import { blankQuery, type WorkbookData } from '../../packages/contracts/src/analytics.js';
import {
  FANYING_PROJECT_ID,
  FANYING_QIYI_PROJECT_ID,
  GUGA_PROJECT_ID,
  FISHING_PROJECT_ID,
} from '../../packages/contracts/src/project-library.js';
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
      [FANYING_QIYI_PROJECT_ID, '凡应-奇异'],
      [FISHING_PROJECT_ID, '钓鱼：巨物猎手'],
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

test('multi-report cleaning, CSV import, category/account matrix, 70/30 primary+explore allocation, JSON strategy & Excel export', async () => {
  const f = fixture();
  const ledger = new Ledger(workerFile, f.path, f.key);
  try {
    await ledger.call('workspace.bootstrap');
    const analysis = analyticsService(ledger, f.dir);

    // 1. Import an XLSX report with category column (using director aliases like 巨物复原) + uncategorized keyword rows
    const xlsx1 = workbook([
      ['视频标题', '播放量', '总完播率', '发布日期', '账号名称', '剧情种类', '作品 ID'],
      ['铠开压路机把院子压平了', 28000, '42%', '2026-12-10', '萌萌', '', 'vid-t1'],
      ['蕾娜开雪球机狂喷雪球', 36000, '45%', '2026-12-11', '萌萌小凡', '', 'vid-t2'],
      ['逻华拿大电钻干活帅呆了', 19000, '40%', '2026-12-12', '萌萌小凡', '', 'vid-t3'],
      ['铠开机械清扫车清落叶', 1800, '21%', '2026-12-12', '净海物语', '', 'vid-t4'],
      ['逻华开高压水枪冲院子', 2400, '24%', '2026-12-12', '净海', '', 'vid-t5'],
      ['蕾娜和咕嘎被铁球追疯了', 52000, '46%', '2026-12-10', '拾叁', '巨物复原', 'vid-g1'],
      ['逻华被石磨追着满村跑', 41000, '44%', '2026-12-11', '拾叁13', '巨物复原', 'vid-g2'],
      ['一条看不出种类的神秘视频', 15000, '38%', '2026-12-12', '大锤', '', 'vid-u1'],
    ]);
    const opened1 = (await analysis('analysisOpen', {
      projectId: FANYING_PROJECT_ID,
      kind: 'metrics',
      name: '12月上旬报表.xlsx',
      base64: xlsx1,
    })) as { token: string; sheets: string[] };
    const sheet1 = (await analysis('analysisSheet', {
      projectId: FANYING_PROJECT_ID,
      token: opened1.token,
      sheet: opened1.sheets[0],
      header: 1,
    })) as { suggested: Record<string, string> };
    expect(sheet1.suggested.category).toBe('c5');
    const prev1 = (await analysis('analysisPreview', {
      projectId: FANYING_PROJECT_ID,
      token: opened1.token,
      sheet: opened1.sheets[0],
      header: 1,
      mapping: sheet1.suggested,
      unit: 'auto',
      from: '2026-12-10',
      to: '2026-12-12',
      approximate: false,
      note: '',
    })) as { id: string; errors: string[] };
    expect(prev1.errors).toEqual([]);
    await analysis('analysisSave', { projectId: FANYING_PROJECT_ID, token: opened1.token, preview: prev1.id });

    // 2. Import a newer CSV report updating vid-t1 views (dedup test) + adding KaiKaiKai & paused account rows
    const csvLines = [
      '视频标题,播放量,总完播率,发布日期,账号名称,作品 ID',
      '铠开压路机把院子压平了,45000,44%,2026-12-10,萌萌小凡,vid-t1',
      '铠一开门被奶茶淹没了,33000,48%,2026-12-13,大锤珂林,vid-d1',
      '蕾娜推开门满屋小黄鸭,29000,43%,2026-12-13,大锤,vid-d2',
      '汐奈暂停号测试高播,99000,50%,2026-12-13,汐奈汐奈奈,vid-p1',
    ].join('\n');
    const opened2 = (await analysis('analysisOpen', {
      projectId: FANYING_PROJECT_ID,
      kind: 'metrics',
      name: '12月中旬补充.csv',
      base64: Buffer.from('\uFEFF' + csvLines, 'utf8').toString('base64'),
    })) as { token: string; sheets: string[] };
    const sheet2 = (await analysis('analysisSheet', {
      projectId: FANYING_PROJECT_ID,
      token: opened2.token,
      sheet: opened2.sheets[0],
      header: 1,
    })) as { suggested: Record<string, string> };
    const prev2 = (await analysis('analysisPreview', {
      projectId: FANYING_PROJECT_ID,
      token: opened2.token,
      sheet: opened2.sheets[0],
      header: 1,
      mapping: sheet2.suggested,
      unit: 'auto',
      from: '2026-12-10',
      to: '2026-12-13',
      approximate: false,
      note: '',
    })) as { id: string; errors: string[] };
    expect(prev2.errors).toEqual([]);
    await analysis('analysisSave', { projectId: FANYING_PROJECT_ID, token: opened2.token, preview: prev2.id });

    // 3. Query strategy: vid-t1 deduplicated to 45000; 巨物复原 -> 大型物体追; 萌萌小凡 is top primary for 工具替换; paused account excluded
    const report = (await analysis('analysisStrategy', { projectId: FANYING_PROJECT_ID })) as any;
    expect(report.summary.totalVideos).toBe(11);
    expect(report.records.find((r: any) => r.identity === 'vid-t1')?.views).toBe(45000);
    const toolCat = report.categories.find((c: any) => c.category === '工具替换');
    expect(toolCat).toBeDefined();
    expect(toolCat.primaryAccounts[0].account).toBe('萌萌小凡');
    expect(toolCat.primaryAccounts[0].hitCount).toBe(3);
    expect(toolCat.primaryAccounts.some((a: any) => a.account === '汐奈汐奈奈')).toBe(false);
    expect(report.categories.find((c: any) => c.category === '大型物体追')?.primaryAccounts[0].account).toBe('拾叁13');
    expect(report.strategyFile && existsSync(report.strategyFile)).toBe(true);
    expect(JSON.parse(readFileSync(report.strategyFile, 'utf8')).categories.length).toBeGreaterThanOrEqual(3);

    // 4. Manual category override updates classification and persists
    const unknownRow = report.records.find((r: any) => r.identity === 'vid-u1');
    expect(unknownRow.category).toBe('未分类');
    const updated = (await analysis('analysisSetCategory', {
      projectId: FANYING_PROJECT_ID,
      updates: [{ videoId: unknownRow.videoId, category: '咕嘎唱歌' }],
    })) as any;
    expect(updated.records.find((r: any) => r.identity === 'vid-u1').category).toBe('咕嘎唱歌');

    // 5. 70/30 allocation plan puts majority of 工具替换 on 萌萌小凡 and reserves 30% for explore accounts (never paused accounts)
    const planned = (await analysis('analysisPlan', {
      projectId: FANYING_PROJECT_ID,
      counts: { 工具替换: 10, 大型物体追: 5 },
    })) as any;
    expect(planned.plan.totalVideos).toBe(15);
    const toolPlan = planned.plan.byCategory.find((c: any) => c.category === '工具替换');
    expect(toolPlan.primaryCount).toBe(7);
    expect(toolPlan.exploreCount).toBe(3);
    expect(toolPlan.distribution.find((d: any) => d.bucket === 'primary')?.account).toBe('萌萌小凡');
    expect(planned.plan.assignments.every((a: any) => !['汐奈汐奈奈', '海履者1号', '凡事有应'].includes(a.account))).toBe(true);

    // 6. Export organized 3-sheet Excel report
    const exported = (await analysis('analysisExportOrganized', { projectId: FANYING_PROJECT_ID })) as { path: string };
    expect(existsSync(exported.path)).toBe(true);
    const exportedBook = XLSX.read(readFileSync(exported.path), { type: 'buffer' });
    expect(exportedBook.SheetNames).toEqual(['账号分发策略', '剧情x账号矩阵', '清洗去重明细']);
  } finally {
    await ledger.close();
  }
});
