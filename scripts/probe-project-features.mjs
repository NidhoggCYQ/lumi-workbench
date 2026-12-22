import { expect } from '@playwright/test';
import { openArchive } from './open-archive.mjs';
import { launchElectronTest } from '../tests/electron-test.ts';
import { mkdtempSync, existsSync, readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import * as XLSX from 'xlsx';
import { buildRoot, cacheRoot, devEnv, evidenceRoot, root } from './paths.mjs';

const profile = mkdtempSync(path.join(cacheRoot, 'profiles/project-features-'));
const packaged = Boolean(process.env.LUMI_PROJECT_EXE);
const app = await launchElectronTest({
  executablePath: process.env.LUMI_PROJECT_EXE ?? path.join(cacheRoot, 'runtimes/electron-45.4.1/electron.exe'),
  args: packaged ? [] : [path.join(buildRoot, 'main.cjs')],
  env: { ...devEnv(), ...(packaged ? {} : { LUMI_SOURCE_ROOT: root }), LUMI_BACKGROUND_TEST: '1', LUMI_TEST_PROFILE: profile },
  timeout: 40000,
});
const workbook = (rows) => {
  const book = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(book, XLSX.utils.aoa_to_sheet(rows), '样例');
  return XLSX.write(book, { type: 'buffer', bookType: 'xlsx', compression: true });
};
try {
  const page = await app.firstWindow();
  await openArchive(page);
  await page.setViewportSize({ width: 1440, height: 900 });
  page.setDefaultTimeout(15000);
  page.on('pageerror', (error) => console.error('Renderer:', error.message));
  await expect(page.locator('.statusbar')).toContainText('业务服务已连接', { timeout: 25000 });
  expect(
    await app.evaluate(({ app, BrowserWindow }) => ({
      packaged: app.isPackaged,
      hidden: BrowserWindow.getAllWindows().every((win) => !win.isVisible()),
    })),
  ).toEqual({ packaged, hidden: true });
  const { version } = JSON.parse(readFileSync(path.join(root, 'package.json'), 'utf8'));
  if (packaged) expect(await app.evaluate(({ app }) => app.getVersion())).toBe(version);
  await expect(page.locator('.sidebar .brand .version')).toHaveText(version);
  const rpc = (method, params = {}) => page.evaluate(({ method, params }) => window.lumi.call(method, params), { method, params });
  const button = (name) => page.getByRole('button', { name, exact: true });
  const overview = await rpc('overview');
  expect(overview.projects.map(({ name }) => name)).toEqual(['咕嘎噜咪', '凡应', '凡应-奇异', '钓鱼：巨物猎手']);
  const projectId = overview.projects[1].id;

  await button('剧情与资料').click();
  const library = page.locator('.library-page');
  await expect(library.locator('.material-card.story')).toHaveCount(5);
  await expect(library.locator('.material-card.image')).toHaveCount(2);
  await library.locator('.project-library-switch').getByRole('button', { name: '凡应', exact: true }).click();
  await expect(library.locator('.material-card.story')).toHaveCount(6);
  await expect(library.locator('.material-card.image')).toHaveCount(7);
  await expect(library.getByRole('img', { name: '筋肉狗参考图' })).toHaveCount(0);
  const fan = library.getByRole('img', { name: '铠参考图', exact: true });
  await expect.poll(() => fan.evaluate((img) => img.naturalWidth)).toBeGreaterThan(0);
  await library.locator('.material-card.story').filter({ hasText: '工具替换' }).first().click();
  await expect(page.getByLabel('资料全文')).toContainText('铠、蕾娜、逻华');
  await button('← 返回剧情与资料').click();
  await page.screenshot({ animations: 'disabled', path: path.join(evidenceRoot, 'fanying-library.png') });

  const chat = await rpc('newChat', { projectId });
  const quote = await rpc('videoCanvasQuote', {
    projectId,
    chatId: chat.id,
    canvasNodeId: 'project-probe',
    modelId: 'wan-3.0',
    resolution: '480p',
    items: [
      {
        title: '凡应清扫演示',
        storyId: 'tool-replace',
        prompt: '咕嘎和铠在院子清扫的测试提示词。',
        durationSeconds: 5,
        aspectRatio: '9:16',
        roles: ['guga', 'kai'],
      },
    ],
  });
  expect(quote.total).toBe('¥1.50');
  await expect(
    rpc('videoCanvasQuote', {
      projectId,
      chatId: chat.id,
      canvasNodeId: 'unsupported-spec',
      modelId: 'wan-3.0',
      resolution: '720p',
      items: [{ title: '验证固定规格', storyId: 'tool-replace', prompt: '测试', durationSeconds: 5, aspectRatio: '9:16', roles: [] }],
    }),
  ).rejects.toThrow('新视频固定为阿里云百炼 480p（Wan 3.0 / HappyWan），请重新报价并确认。');
  await expect(
    rpc('videoCanvasQuote', {
      projectId,
      chatId: chat.id,
      canvasNodeId: 'wrong-reference',
      modelId: 'wan-3.0',
      resolution: '480p',
      items: [
        { title: '验证项目隔离', storyId: 'tool-replace', prompt: '测试', durationSeconds: 5, aspectRatio: '9:16', roles: ['muscle-dog'] },
      ],
    }),
  ).rejects.toThrow('MATERIAL_NOT_FOUND');

  await button('每日批次').click();
  const daily = page.locator('.batch-workspace');
  await expect(daily.getByText('当前筛选范围没有制作任务。', { exact: false })).toBeVisible();
  await expect(daily.getByText('凡应清扫演示', { exact: true })).toHaveCount(0);
  await daily.getByLabel('筛选当前进度').selectOption('quote');
  await expect(daily.getByText('凡应清扫演示', { exact: true })).toBeVisible();
  await daily.getByRole('button', { name: '编辑发布标题 凡应清扫演示' }).click();
  await daily.getByLabel('发布标题 凡应清扫演示', { exact: true }).fill('本地发布标题');
  await daily.getByRole('button', { name: '保存', exact: true }).click();
  await expect(daily.getByRole('button', { name: '本地发布标题', exact: true })).toBeVisible();
  await daily.getByLabel('设置进度 凡应清扫演示').selectOption('succeeded');
  await expect.poll(async () => (await rpc('dailyRows', { projectId })).rows[0].progress).toBe('succeeded');
  await daily.getByRole('button', { name: '查看提示词' }).click();
  await expect(page.getByRole('dialog', { name: '任务详情' })).toContainText('咕嘎和铠在院子清扫');
  await button('关闭').click();
  await button('一键更新').click();
  await button('开始整理').click();
  await expect(daily.getByRole('status')).toContainText('跳过未收片 1 条');
  await page.screenshot({ animations: 'disabled', path: path.join(evidenceRoot, 'daily-project-batch.png') });
  await daily.getByRole('button', { name: '删除未确认报价 凡应清扫演示' }).click();
  const deleteDraft = daily.getByRole('dialog', { name: '删除未确认报价' });
  await deleteDraft.getByRole('button', { name: '取消' }).click();
  await expect(daily.getByText('凡应清扫演示', { exact: true })).toBeVisible();
  await daily.getByRole('button', { name: '删除未确认报价 凡应清扫演示' }).click();
  await deleteDraft.getByRole('button', { name: '删除报价' }).click();
  await expect(daily.getByText('凡应清扫演示', { exact: true })).toHaveCount(0);
  expect((await rpc('dailyRows', { projectId })).rows).toEqual([]);

  await button('数据分析').click();
  const analysis = page.locator('.analysis-workspace');
  const period = async () => {
    await analysis.getByLabel('数据开始日期').fill('2026-11-20');
    await analysis.getByLabel('数据结束日期').fill('2026-11-28');
  };
  await analysis.getByLabel('选择作品 Excel').setInputFiles({
    name: '凡应作品.xlsx',
    mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    buffer: workbook([
      ['视频标题', '播放量', '发布时间', '账号名称', '5秒完播率', '作品ID'],
      ['凡应清扫演示', 120000, '2026-11-20', '测试账号', '60%', 'fixture-001'],
      ['凡应场景测试', 0, '2026-11-22', '测试账号', '0%', 'fixture-002'],
    ]),
  });
  await period();
  await button('更新预览').click();
  await expect(analysis.getByLabel('导入预览')).toContainText('2 行有效明细');
  await button('确认保存导入').click();
  await expect(analysis.getByRole('region', { name: '指标透视' })).toContainText('120,000');
  await expect(analysis.getByLabel('按发布日期绘制的指标趋势').locator('canvas')).toBeVisible();
  await button('导出 Excel').click();
  await expect(analysis.getByText(/已导出.*指标汇总\.xlsx/)).toBeVisible();
  expect(existsSync(path.join(profile, 'desktop', '数据分析-凡应'))).toBe(true);
  await page.screenshot({ animations: 'disabled', path: path.join(evidenceRoot, 'project-analysis-metrics.png') });

  await analysis.getByRole('tab', { name: '逐秒留存导入' }).click();
  await analysis.getByLabel('选择逐秒留存 Excel').setInputFiles({
    name: '凡应留存.xlsx',
    mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    buffer: workbook([
      ['播放秒数', '账号留存率', '同类作品留存率'],
      [1, '100%', '90%'],
      [3, '60%', '80%'],
    ]),
  });
  await period();
  await button('更新预览').click();
  await button('确认保存留存').click();
  await expect(analysis.getByRole('heading', { name: '逐秒留存对比' })).toBeVisible();
  await expect(analysis.getByLabel('逐秒留存曲线').locator('canvas')).toBeVisible();
  await button('下载 Excel 模板').click();
  await expect(analysis.getByText(/模板已保存到/)).toBeVisible();
  expect(readdirSync(path.join(profile, 'desktop', '数据分析-凡应')).length).toBeGreaterThan(0);

  await analysis.getByRole('tab', { name: '爆款分析' }).click();
  await expect(analysis.getByRole('row', { name: /凡应清扫演示.*120,000/ })).toBeVisible();
  await analysis.getByLabel('播放量档位').selectOption('70000');
  await button('写复盘').click();
  await analysis.getByLabel('选题', { exact: true }).fill('测试选题');
  await button('保存复盘').click();
  await expect(analysis.getByRole('status')).toContainText('复盘已保存');
  await page.locator('.project-name').getByText('咕嘎噜咪', { exact: true }).click();
  await expect(analysis.getByText('咕嘎噜咪 · 作品表现、留存与复盘')).toBeVisible();
  expect(await rpc('analysisList', { projectId: overview.projects[0].id })).toEqual([]);
  if (packaged) {
    await page.locator('.project-name').getByText('凡应', { exact: true }).click();
    await page.locator('.project-chats .chat-link').getByText('新对话', { exact: true }).click();
    await page.getByRole('tab', { name: '画布' }).click();
    const frame = page.frameLocator('iframe[title="BeatDesign 媒体画布"]');
    await expect(frame.locator('.react-flow')).toBeVisible({ timeout: 25000 });
    await expect(frame.locator('html')).toHaveClass('dark');
    await expect(frame.getByRole('button', { name: '缩小画布' })).not.toHaveCSS('background-color', 'rgb(255, 255, 255)');
  }
  console.log(
    'Project features PASS: two project libraries, scoped references, daily workflow, Excel import/export, retention and highlights.',
  );
} finally {
  await app.close();
}
