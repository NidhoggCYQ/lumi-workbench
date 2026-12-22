import { expect } from '@playwright/test';
import { openArchive } from './open-archive.mjs';
import { launchElectronTest } from '../tests/electron-test.ts';
import { cacheRoot, buildRoot, root, evidenceRoot, devEnv } from './paths.mjs';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
const profile = mkdtempSync(path.join(cacheRoot, 'profiles/desktop-design-'));
const { version } = JSON.parse(readFileSync(path.join(root, 'package.json'), 'utf8'));
const checks = [],
  errors = [];
const launch = () =>
  launchElectronTest({
    executablePath: path.join(cacheRoot, 'runtimes/electron-45.4.1/electron.exe'),
    args: [path.join(buildRoot, 'main.cjs')],
    env: { ...devEnv(), LUMI_SOURCE_ROOT: root, LUMI_TEST_PROFILE: profile, LUMI_BACKGROUND_TEST: '1' },
    timeout: 30000,
  });
let app, page;
async function attach() {
  app = await launch();
  page = await app.firstWindow();
  await openArchive(page);
  page.setDefaultTimeout(10000);
  page.on('pageerror', (error) => errors.push(error.message));
  await expect(page.getByRole('tab', { name: '对话' })).toBeVisible();
  await expect(page.locator('.statusbar')).toContainText('业务服务已连接');
  expect(await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().every((w) => !w.isVisible()))).toBe(true);
}
const rpc = (method, params = {}) => page.evaluate(({ method, params }) => window.lumi.call(method, params), { method, params });
const tab = (name) => page.getByRole('tab', { name, exact: false });
async function noOverflow() {
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth && document.body.scrollWidth <= innerWidth)).toBe(
    true,
  );
  expect(await page.locator('.workspace').evaluate((el) => el.scrollWidth <= el.clientWidth + 1)).toBe(true);
}
try {
  await attach();
  await page.setViewportSize({ width: 1440, height: 900 });
  await expect(page.getByRole('heading', { name: '这次，想做什么作品？' })).toBeVisible();
  const brandMark = page.locator('.sidebar .brand-mark');
  await expect(brandMark).toBeVisible();
  const sidebarVersion = page.locator('.sidebar .brand .version');
  await expect(sidebarVersion).toHaveText(version);
  await expect(sidebarVersion).toBeInViewport();
  await expect.poll(() => brandMark.evaluate((img) => img.naturalWidth)).toBeGreaterThanOrEqual(256);
  await expect(page.locator('.welcome .brand-mark, .welcome .assistant-symbol')).toHaveCount(0);
  expect(
    await app.evaluate(
      ({ nativeImage }, iconPath) => !nativeImage.createFromPath(iconPath).isEmpty(),
      path.join(buildRoot, 'renderer/branding/lumi-app.ico'),
    ),
  ).toBe(true);
  await page.screenshot({ animations: 'disabled', path: path.join(evidenceRoot, 'workbench-design-light.png') });
  checks.push('Hidden Electron only; shell loads the brand PNG and Windows ICO, project tree, tabs and state pane');

  await page.getByRole('button', { name: '新建会话', exact: true }).click();
  const disposableLink = page.locator('.project-chats .chat-link[aria-current="page"]');
  await expect(disposableLink).toBeVisible();
  const disposable = (await rpc('overview')).chats[0];
  await disposableLink.click({ button: 'right' });
  await page.getByRole('menuitem', { name: '删除对话' }).click();
  const deleteDialog = page.getByRole('dialog', { name: '删除对话？' });
  await deleteDialog.getByRole('button', { name: '取消' }).click();
  await expect(disposableLink).toBeVisible();
  await disposableLink.click({ button: 'right' });
  await page.getByRole('menuitem', { name: '删除对话' }).click();
  await deleteDialog.getByRole('button', { name: '确认删除' }).click();
  await expect(deleteDialog).toHaveCount(0);
  await expect(disposableLink).toHaveCount(0);
  await expect(rpc('getChat', { projectId: disposable.projectId, id: disposable.id })).rejects.toThrow('CHAT_NOT_IN_PROJECT');
  checks.push('Right-click menu: cancel keeps the chat; confirmation deletes it from the local workspace');

  const composer = () => page.getByRole('textbox', { name: '发送给噜咪的消息' });
  await composer().fill('请记住：紫色纸飞机。');
  await page.getByRole('button', { name: '发送消息', exact: true }).click();
  await expect(page.locator('.message.assistant')).toContainText('已将这条信息保存在本次会话中', { timeout: 30000 });
  let overview = await rpc('overview');
  const a = overview.projects[0],
    chatA = overview.chats.find((c) => c.projectId === a.id);
  await composer().fill('这是项目甲未发送的草稿');
  await page.getByRole('button', { name: '新建项目', exact: true }).click();
  await page.getByRole('textbox', { name: '项目名称', exact: true }).fill('第二个创作项目');
  await page.getByRole('button', { name: '创建项目', exact: true }).click();
  await expect(page.locator('.workspace-header')).toContainText('第二个创作项目');
  await expect(composer()).toHaveValue('');
  const b = (await rpc('overview')).projects.find((p) => p.name === '第二个创作项目');
  const chatB = await rpc('newChat', { projectId: b.id });
  const chatB2 = await rpc('newChat', { projectId: b.id });
  const responses = await page.evaluate(
    async ({ projectId, ids }) =>
      Promise.all(ids.map((id, index) => window.lumi.call('chat', { projectId, id, text: '请记住：会话专属词' + index }))),
    { projectId: b.id, ids: [chatB.id, chatB2.id] },
  );
  expect(responses.every((c) => c.messages.length === 2 && !c.messages.some((m) => m.pending))).toBe(true);
  expect(responses[0].sessionId).not.toBe(responses[1].sessionId);
  await expect(
    page.evaluate(({ projectId, id }) => window.lumi.call('getChat', { projectId, id }), { projectId: b.id, id: chatA.id }),
  ).rejects.toThrow('CHAT_NOT_IN_PROJECT');
  await page.getByRole('button', { name: a.name, exact: true }).click();
  await expect(composer()).toHaveValue('这是项目甲未发送的草稿');
  await expect(page.locator('.message.user')).toHaveCount(1);
  checks.push('Project creation, concurrent real DSH fake-model sessions, project scope rejection, unsent draft switching');

  await tab('任务').click();
  await page.getByRole('button', { name: '新建本地实验', exact: true }).click();
  await expect(page.getByRole('article', { name: '原批次审阅包' })).toBeVisible();
  await expect(page.locator('.quote-footer')).toContainText('¥4.50');
  const batch = (await rpc('overview')).batches.find((row) => row.projectId === a.id);
  await page.screenshot({ animations: 'disabled', path: path.join(evidenceRoot, 'workbench-design-tasks.png') });
  await tab('对话').click();
  await page.getByLabel('关联原批次').selectOption(batch.id);
  await page.getByRole('button', { name: /查看完整审阅包/ }).click();
  await expect(page.getByRole('article', { name: '原批次审阅包' })).toBeVisible();
  const bound = await rpc('getChat', { projectId: a.id, id: chatA.id });
  expect(bound.boundBatchId).toBe(batch.id);
  expect(bound.sessionId).toBe(chatA.sessionId);
  await expect(
    page.evaluate(({ projectId, id, batchId }) => window.lumi.call('bindBatch', { projectId, id, batchId, expectedRevision: 0 }), {
      projectId: b.id,
      id: chatB.id,
      batchId: batch.id,
    }),
  ).rejects.toThrow('BATCH_NOT_IN_PROJECT');
  await expect(
    page.evaluate(({ projectId, batchId }) => window.lumi.call('approveDemo', { projectId, batchId }), {
      projectId: a.id,
      batchId: batch.id,
    }),
  ).rejects.toThrow('NATIVE_UI_REQUIRES_FOREGROUND_VALIDATION');
  expect((await rpc('overview')).fakeStats.wirePosts).toBe(0);
  checks.push('Same-batch binding and real exact-quote display; no automatic approval; cross-project binding refused; POST zero');

  await tab('任务').click();
  await page.locator('.test-tools summary').click();
  await page.getByLabel('1000 条虚构列表压力样本').check();
  await expect.poll(() => page.locator('.task-row').count()).toBeGreaterThan(0);
  expect(await page.locator('.task-row').count()).toBeLessThan(30);
  await page.locator('.task-list').evaluate((el) => {
    el.scrollTop = el.scrollHeight;
  });
  await expect(page.locator('.task-row').last()).toHaveAttribute('data-row-id', 'synthetic-999');
  await page.locator('.task-row').last().click();
  await expect(page.locator('.details')).toContainText('synthetic-999');
  await page.getByLabel('1000 条虚构列表压力样本').uncheck();
  expect((await rpc('overview')).batches).toHaveLength(1);
  checks.push('1000 virtual rows with stable selection; presentation samples never enter ledger');

  await page.getByRole('button', { name: '剧情与资料', exact: true }).click();
  const expectedMaterials = (await rpc('materials')).length;
  await expect(page.locator('.material-card')).toHaveCount(expectedMaterials);
  await page.screenshot({ animations: 'disabled', path: path.join(evidenceRoot, 'workbench-design-library.png') });
  await page
    .locator('.material-card')
    .filter({ has: page.getByRole('heading', { name: '工具替换', exact: true }) })
    .click();
  await expect(page.getByLabel('资料全文')).toContainText('工具');
  const actualText = (await rpc('material', { id: 'tool-replace' })).text;
  expect(actualText.length).toBeGreaterThan(1000);
  await expect(page.getByLabel('资料全文')).toContainText(
    actualText
      .split('\n')
      .filter((line) => line.trim())
      .at(-1)
      .replace(/^#+ /, ''),
  );
  await page.getByRole('button', { name: '← 返回剧情与资料' }).click();
  await page
    .locator('.material-card')
    .filter({ has: page.getByRole('heading', { name: '咕嘎', exact: true }) })
    .click();
  await expect(page.getByRole('img', { name: '咕嘎正式参考图', exact: true })).toBeVisible();
  expect(await page.locator('.reference-preview img').evaluate((img) => img.complete && img.naturalWidth > 0)).toBe(true);
  checks.push('Full verified story body and actual reference image display; no fabricated channel binding');

  await page.getByRole('button', { name: '设置', exact: true }).click();
  await page.getByRole('button', { name: '← 返回工作区' }).click();
  await tab('画布').click();
  await expect(composer()).toHaveCount(0);
  const canvas = page.frameLocator('iframe[title="BeatDesign 媒体画布"]');
  await expect(canvas.locator('.react-flow')).toBeVisible({ timeout: 20000 });
  await expect(canvas.locator('.lumi-canvas-bar')).toContainText('修改已保存');
  await tab('作品').click();
  await expect(page.getByText('当前 0 份可审核测试片')).toBeVisible();
  await tab('画布').focus();
  await page.keyboard.press('End');
  await expect(tab('作品')).toHaveAttribute('aria-selected', 'true');
  await page.keyboard.press('Home');
  await expect(tab('对话')).toHaveAttribute('aria-selected', 'true');

  await page.getByRole('button', { name: '设置', exact: true }).click();
  await expect(page.getByRole('button', { name: /DeepSeek/ })).toBeVisible();
  await page.getByRole('button', { name: '外观', exact: true }).click();
  await page.getByLabel('显示模式').selectOption('dark');
  await page.getByLabel('增强边界对比').check();
  await page.getByLabel('文字大小').selectOption('1.2');
  await page.getByRole('button', { name: '← 返回工作区' }).click();
  await page.screenshot({ animations: 'disabled', path: path.join(evidenceRoot, 'workbench-design-dark.png') });
  await page.setViewportSize({ width: 960, height: 768 });
  await noOverflow();
  await page.getByRole('button', { name: '切换项目状态栏' }).click();
  await expect(page.getByRole('complementary', { name: '当前项目状态' })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('complementary', { name: '当前项目状态' })).toHaveCount(0);
  await page.setViewportSize({ width: 800, height: 700 });
  await noOverflow();
  await page.getByRole('button', { name: '打开项目侧栏' }).click();
  await expect(page.getByRole('textbox', { name: '搜索项目或会话' })).toBeVisible();
  await expect(sidebarVersion).toHaveText(version);
  await expect(sidebarVersion).toBeInViewport();
  await page.keyboard.press('Escape');
  await page.screenshot({ animations: 'disabled', path: path.join(evidenceRoot, 'workbench-design-narrow.png') });
  checks.push(
    'Keyboard tabs, actual embedded canvas and honest unavailable review, collapsed panels, 960/800 widths with 120% in-app text scale',
  );

  await app.close();
  app = undefined;
  await attach();
  await expect(page.locator('html')).toHaveClass(/dark/);
  await expect(page.locator('.message.assistant')).toContainText('已将这条信息保存在本次会话中');
  await expect(composer()).toHaveValue('这是项目甲未发送的草稿');
  await expect(page.getByLabel('关联原批次')).toHaveValue(batch.id);
  const restored = await rpc('getChat', { projectId: a.id, id: chatA.id });
  expect(restored.sessionId).toBe(chatA.sessionId);
  expect(restored.bindingRevision).toBe(bound.bindingRevision);
  await composer().fill('你记得我之前说的词吗？');
  await page.getByRole('button', { name: '发送消息', exact: true }).click();
  await expect(page.locator('.message.assistant').last()).toContainText('紫色纸飞机', { timeout: 30000 });
  await expect(page.getByRole('article', { name: '原批次审阅包' })).toHaveCount(0);
  await expect(page.locator('.message.assistant').last()).toBeInViewport();
  expect((await rpc('overview')).fakeStats.wirePosts).toBe(0);
  checks.push('Cold restart restores original DSH identity, history, draft, preferences and batch binding without creating POST');
  await page.setViewportSize({ width: 1366, height: 768 });
  await noOverflow();
  await page.getByRole('button', { name: '切换明暗主题' }).click();
  await page.screenshot({ animations: 'disabled', path: path.join(evidenceRoot, 'workbench-design-conversation.png') });
  await composer().fill('读取工具替换全文');
  await page.getByRole('button', { name: '发送消息', exact: true }).click();
  await expect(page.locator('.message.assistant').last().locator('.tool-activity summary')).toContainText('本轮工具记录', {
    timeout: 30000,
  });
  await page.locator('.message.assistant').last().locator('.tool-activity summary').click();
  await expect(page.locator('.message.assistant').last().locator('.tool-activity')).toContainText('核对剧情全文');
  const story = await rpc('material', { id: 'tool-replace' });
  await expect(page.locator('.message.assistant').last().locator('.tool-source')).toContainText(story.sha256);
  const withTools = await rpc('getChat', { projectId: a.id, id: chatA.id });
  expect(withTools.toolTraces).toHaveLength(1);
  expect(withTools.toolTraces[0].status).toBe('SUCCEEDED');
  await page.screenshot({ animations: 'disabled', path: path.join(evidenceRoot, 'workbench-design-tool-trace.png') });
  checks.push('Actual DSH business tool read shown under its assistant message with real source SHA');
  await app.close();
  app = undefined;
  await attach();
  await expect(page.locator('.message.assistant').last().locator('.tool-activity summary')).toContainText('本轮工具记录');
  const restoredTools = await rpc('getChat', { projectId: a.id, id: chatA.id });
  expect(restoredTools.toolTraces).toEqual(withTools.toolTraces);
  expect(restoredTools.sessionId).toBe(chatA.sessionId);
  expect((await rpc('overview')).fakeStats.wirePosts).toBe(0);
  checks.push('Tool receipts survive UI and service cold restart under original session; no generation POST');
  if (errors.length) throw new Error(errors.join('\n'));
  writeFileSync(
    path.join(evidenceRoot, 'desktop-design-probe.json'),
    JSON.stringify(
      {
        passed: true,
        profile,
        checks,
        errors,
        realModelRequests: 0,
        realVideoRequests: 0,
        fakeVideoPosts: 0,
        nativeApproval: 'NOT_YET_VERIFIED',
        actualWindowsDpiScaling: 'NOT_TESTED',
        production: false,
      },
      null,
      2,
    ),
  );
  console.log('Desktop design probe PASS:', checks.length, 'groups; no foreground window; zero generation POST.');
} catch (error) {
  if (page && !page.isClosed())
    await page.screenshot({ animations: 'disabled', path: path.join(evidenceRoot, 'workbench-design-failure.png') }).catch(() => {});
  throw error;
} finally {
  if (app) await app.close();
}
