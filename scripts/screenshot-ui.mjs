// Captures screenshots of the main pages from a hidden Electron window (never shown on screen).
// Output: <cache>/evidence/ui/*.png. Uses a fresh throwaway profile and the offline demo model.
import { _electron as electron } from '@playwright/test';
import { cacheRoot, buildRoot, root, evidenceRoot, devEnv } from './paths.mjs';
import { mkdirSync, mkdtempSync } from 'node:fs';
import path from 'node:path';

const out = path.join(evidenceRoot, 'ui');
mkdirSync(out, { recursive: true });
const profile = mkdtempSync(path.join(cacheRoot, 'profiles/screenshot-'));
const app = await electron.launch({
  executablePath: path.join(cacheRoot, 'runtimes/electron-45.4.1/electron.exe'),
  args: ['--noerrdialogs', path.join(buildRoot, 'main.cjs')],
  env: { ...devEnv(), LUMI_SOURCE_ROOT: root, LUMI_TEST_PROFILE: profile, LUMI_BACKGROUND_TEST: '1' },
  timeout: 30000,
});
try {
  const page = await app.firstWindow();
  page.setDefaultTimeout(30000);
  const width = Number(process.env.SHOT_WIDTH ?? 1280),
    height = Number(process.env.SHOT_HEIGHT ?? 800);
  await page.setViewportSize({ width, height });
  await page.getByRole('textbox', { name: '发送给噜咪的消息' }).waitFor();
  const shot = (name) => page.screenshot({ animations: 'disabled', path: path.join(out, name + '.png') });
  await shot('01-welcome');

  await page
    .getByRole('textbox', { name: '发送给噜咪的消息' })
    .fill('试做一份工具替换方案：用小扫帚清理满院落叶，再换清扫车把落叶收干净。');
  await page.getByRole('button', { name: '发送消息', exact: true }).click();
  await page.locator('.message.assistant').last().getByText('已保存 · 详情').waitFor({ timeout: 60000 });
  await page.waitForTimeout(500);
  await shot('02-chat-plan');

  await page.getByRole('tab', { name: '任务' }).click();
  await shot('03-tasks');
  await page.getByRole('tab', { name: '作品' }).click();
  await shot('04-review');
  await page.getByRole('button', { name: '计费', exact: true }).click();
  await shot('05-billing');
  await page.getByRole('button', { name: '设置', exact: true }).click();
  await page.getByRole('button', { name: /DeepSeek/ }).click();
  await shot('06-settings-models');
  await page.getByRole('button', { name: '剧情与资料', exact: true }).click();
  await shot('07-library');
  console.log('Screenshots:', out);
} finally {
  await app.close();
}
