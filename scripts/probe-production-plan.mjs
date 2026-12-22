import { expect } from '@playwright/test';
import { openArchive } from './open-archive.mjs';
import { launchElectronTest } from '../tests/electron-test.ts';
import { mkdtempSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { cacheRoot, buildRoot, root, evidenceRoot, devEnv } from './paths.mjs';

const profile = mkdtempSync(path.join(cacheRoot, 'profiles/production-plan-'));
let app, page;
const errors = [];
async function launch() {
  app = await launchElectronTest({
    executablePath: path.join(cacheRoot, 'runtimes/electron-45.4.1/electron.exe'),
    args: [path.join(buildRoot, 'main.cjs')],
    env: { ...devEnv(), LUMI_SOURCE_ROOT: root, LUMI_TEST_PROFILE: profile, LUMI_BACKGROUND_TEST: '1' },
    timeout: 30000,
  });
  page = await app.firstWindow();
  await openArchive(page);
  page.on('pageerror', (error) => errors.push(error.message));
  await expect(page.locator('.statusbar')).toContainText('业务服务已连接');
  expect(await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().every((window) => !window.isVisible()))).toBe(true);
}
const rpc = (method, params = {}) => page.evaluate(({ method, params }) => window.lumi.call(method, params), { method, params });
const plan = () => page.getByRole('article', { name: '制作方案', exact: true });
const review = () => page.getByRole('article', { name: '原批次审阅包', exact: true });
const file = path.join(evidenceRoot, 'production-plan-ui-probe.json');
try {
  await launch();
  await page.getByRole('button', { name: '试做一份制作方案', exact: true }).click();
  const composer = page.getByRole('textbox', { name: '发送给噜咪的消息' });
  await expect(composer).toHaveValue(/清扫车/);
  await page.getByRole('button', { name: '发送消息', exact: true }).click();
  await expect(plan()).toContainText('满院落叶清扫', { timeout: 30000 });
  await expect(plan()).toContainText('待确认');
  await expect(plan().locator('.review-prompt')).toContainText('这下连墙角都干净了');
  await plan().getByText('自查、修正与复查', { exact: true }).click();
  await expect(plan().getByText(/逐段复查/)).toBeVisible();
  const before = await rpc('overview');
  expect(before.batches).toHaveLength(0);
  expect(before.fakeStats.wirePosts).toBe(0);
  await plan().getByRole('button', { name: '确认方案并查看模拟报价' }).click();
  await expect(review()).toContainText('满院落叶清扫');
  await expect(review()).toContainText('¥4.50');
  await expect(review()).toContainText('2 份本地模拟引用');
  await expect(plan()).toContainText('已确认');
  const confirmed = await rpc('overview');
  expect(confirmed.batches).toHaveLength(1);
  expect(confirmed.fakeStats.wirePosts).toBe(0);
  const [batch] = confirmed.batches;
  await expect(rpc('approveDemo', { projectId: batch.projectId, batchId: batch.id })).rejects.toThrow(
    'NATIVE_UI_REQUIRES_FOREGROUND_VALIDATION',
  );
  await app.close();
  app = undefined;
  await launch();
  await expect(plan()).toContainText('已确认');
  await plan().getByRole('button', { name: '查看关联批次' }).click();
  await expect(review()).toContainText('满院落叶清扫');
  const restored = await rpc('overview');
  expect(restored.batches.map((row) => row.id)).toEqual([batch.id]);
  expect(restored.fakeStats.wirePosts).toBe(0);
  expect(errors).toEqual([]);
  writeFileSync(
    file,
    JSON.stringify(
      {
        passed: true,
        hiddenWindows: true,
        scenario: 'chat → saved plan → confirm → same mock quote → restart',
        mockVideoPosts: 0,
        nativeApproval: 'NOT_RUN',
      },
      null,
      2,
    ),
  );
  console.log('Production plan UI probe PASS: draft, confirmation, quote and restart; no visible windows.');
} catch (error) {
  writeFileSync(file, JSON.stringify({ passed: false, error: String(error), errors }, null, 2));
  throw error;
} finally {
  if (app) await app.close();
}
