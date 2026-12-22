import { randomUUID } from 'node:crypto';
import { mkdtempSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { expect } from '@playwright/test';
import { openArchive } from './open-archive.mjs';
import { launchElectronTest } from '../tests/electron-test.ts';
import { ScriptedModel } from '../tests/fakes/scripted-model.ts';
import { FakeVideoPlatforms } from '../tests/fakes/video-platforms.ts';
import { buildRoot, cacheRoot, devEnv, root } from './paths.mjs';

const profile = mkdtempSync(path.join(cacheRoot, 'profiles/canvas-quote-'));
const modelKey = 'sk-' + randomUUID();
const videoKey = 'wan-' + randomUUID();
const platforms = await new FakeVideoPlatforms(
  videoKey,
  readFileSync(path.join(root, 'vendor/beatdesign/tests/fixtures/tiny-black.mp4')),
).start();
const model = await new ScriptedModel(modelKey, ({ lastUser, toolResults }) => {
  const quoteId = /Q-[A-F0-9]{8}/.exec(lastUser)?.[0];
  if (quoteId && toolResults.length === 0) return { tool: { name: 'lumi_quote_confirm', args: { quoteId } } };
  return { text: toolResults[0] ?? '等待用户确认本次画布报价。' };
}).start();
const packagedExe = process.env.LUMI_PACKAGED_PROBE_EXE;
let app;
try {
  app = await launchElectronTest({
    executablePath: packagedExe ?? path.join(cacheRoot, 'runtimes/electron-45.4.1/electron.exe'),
    args: packagedExe ? [] : [path.join(buildRoot, 'main.cjs')],
    env: { ...devEnv(), LUMI_SOURCE_ROOT: root, LUMI_TEST_PROFILE: profile, LUMI_BACKGROUND_TEST: '1' },
  });
  const page = await app.firstWindow();
  await openArchive(page);
  page.setDefaultTimeout(10000);
  page.on('pageerror', (error) => console.error(error.stack));
  const rpc = (method, params = {}) => page.evaluate(({ method, params }) => window.lumi.call(method, params), { method, params });
  await rpc('saveAiSettings', {
    activeProvider: 'custom',
    providers: { custom: { baseUrl: model.origin + '/v1', model: 'scripted' } },
  });
  await rpc('setAiKey', { provider: 'custom', key: modelKey });
  await rpc('setVideoKey', { channel: 'wan', key: videoKey });
  await rpc('saveVideoSettings', {
    wan: { baseUrl: platforms.origin + '/wan/api/v1' },
    videoRoot: path.join(profile, 'videos'),
    pollIntervalMs: 0,
  });
  await page.getByRole('button', { name: '新建会话', exact: true }).click();
  await expect(page.locator('.breadcrumb b')).toHaveText('新对话');
  const canvasTab = page.getByRole('tab', { name: '画布' });
  await canvasTab.click();
  await expect(canvasTab).toHaveAttribute('aria-selected', 'true');
  const frame = page.frameLocator('iframe[title="BeatDesign 媒体画布"]');
  await frame.getByRole('button', { name: '生成节点', exact: true }).click();
  await frame.locator('.react-flow__node').first().click();
  await frame.locator('textarea').first().fill('15秒，竖屏。咕嘎和筋肉狗从小扫帚换到清扫车。');
  await frame.getByRole('button', { name: '开始生成', exact: true }).click();
  const form = page.getByRole('dialog', { name: '画布视频报价' });
  await expect(form.getByLabel('视频模型（480P）')).toHaveValue('wan-3.0');
  await expect(form.getByRole('option', { name: 'Wan 3.0 · 480P' })).toHaveCount(1);
  await expect(form.getByRole('option', { name: 'HappyWan · 480P' })).toHaveCount(1);
  await form.getByLabel('成片名').fill('画布测试片');
  await form.getByLabel('时长（秒）').fill('5');
  await form.getByRole('checkbox', { name: '咕嘎' }).check();
  await form.getByRole('checkbox', { name: '筋肉狗' }).check();
  const third = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aF1sAAAAASUVORK5CYII=';
  await form
    .getByLabel('选择外部参考图')
    .setInputFiles({ name: '机械火龙.png', mimeType: 'image/png', buffer: Buffer.from(third, 'base64') });
  await expect(form.getByText('第 3 张 · 机械火龙.png')).toBeVisible();
  await form.getByRole('button', { name: '报价并返回对话' }).click();
  const quote = page.getByRole('article', { name: '报价' });
  await expect(quote).toContainText('画布测试片');
  expect(platforms.creates).toHaveLength(0);
  await page.getByRole('button', { name: /确认画布报价 Q-/ }).click();
  await expect(quote).toContainText('已存盘', { timeout: 30000 });
  expect(platforms.creates).toHaveLength(1);
  expect(platforms.creates[0].body.input.media).toHaveLength(3);
  expect(platforms.creates[0].body.input.media[2].url).toBe('data:image/png;base64,' + third);
  await canvasTab.click();
  await frame.getByRole('button', { name: '适配全部节点', exact: true }).click();
  const result = frame.locator('[data-card-id^="lumi-result:"]');
  await expect(result).toBeVisible({ timeout: 10000 });
  await expect.poll(async () => result.locator('video').evaluate((player) => player.readyState)).toBeGreaterThan(0);
  console.log('Canvas quote probe PASS: quote, chat confirmation, saved result node and reference image.');
} finally {
  if (app) await app.close();
  await model.close();
  await platforms.close();
}
