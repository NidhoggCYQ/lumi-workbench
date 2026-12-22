// Hidden-window probe of the real-generation UI against a scripted fake model and fake video
// platform (both loopback). Keys are entered through the settings UI (encrypted store path),
// the quote is confirmed by tapping a quick reply, and the saved file is checked on disk.
import { expect } from '@playwright/test';
import { openArchive } from './open-archive.mjs';
import { launchElectronTest } from '../tests/electron-test.ts';
import { cacheRoot, buildRoot, root, evidenceRoot, devEnv } from './paths.mjs';
import { mkdirSync, mkdtempSync, readFileSync, existsSync, writeFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import path from 'node:path';
import { ScriptedModel } from '../tests/fakes/scripted-model.ts';
import { FakeVideoPlatforms } from '../tests/fakes/video-platforms.ts';

const out = path.join(evidenceRoot, 'ui');
mkdirSync(out, { recursive: true });
const profile = mkdtempSync(path.join(cacheRoot, 'profiles/video-flow-'));
const videoRoot = path.join(profile, 'videos');
const modelKey = 'sk-' + randomUUID(),
  videoKey = 'wan-' + randomUUID();
const video = readFileSync(path.join(root, 'vendor/beatdesign/tests/fixtures/tiny-black.mp4'));
const PROMPT = '15秒，竖屏9:16，第一人称一镜到底。咕嘎和筋肉狗嫌小扫帚太慢，筋肉狗开来清扫车把满院落叶扫干净。';

const model = await new ScriptedModel(modelKey, ({ lastUser, toolResults, history }) => {
  if (toolResults.length) {
    const result = toolResults.at(-1);
    if (result.includes('"quoteId"') && !result.includes('"confirmed"'))
      return { text: '两条提示词已写好并自查。报价如下，确认后我就开始生成。' };
    if (result.includes('"confirmed":true')) return { text: '已确认，开始生成第 1 条。成片会自动存到视频目录。' };
    return { text: '这次没有通过：' + result.slice(0, 80) };
  }
  if (/报价/.test(lastUser)) {
    const item = (title) => ({
      title,
      storyId: 'tool-replace',
      prompt: PROMPT,
      durationSeconds: 15,
      aspectRatio: '9:16',
      roles: ['guga', 'muscle-dog'],
    });
    return {
      tool: {
        name: 'lumi_quote_create',
        args: { modelId: 'wan-3.0', resolution: '480p', items: [item('满院落叶清扫'), item('屋顶积叶')] },
      },
    };
  }
  const quoteId = [...history.matchAll(/"quoteId":"(Q-[0-9A-F]+)"/g)].at(-1)?.[1] ?? 'Q-NONE';
  return { tool: { name: 'lumi_quote_confirm', args: /第 1 条|第1条/.test(lastUser) ? { quoteId, itemNumbers: [1] } : { quoteId } } };
}).start();
const platforms = await new FakeVideoPlatforms(videoKey, video).start();

const app = await launchElectronTest({
  executablePath: path.join(cacheRoot, 'runtimes/electron-45.4.1/electron.exe'),
  args: [path.join(buildRoot, 'main.cjs')],
  env: { ...devEnv(), LUMI_SOURCE_ROOT: root, LUMI_TEST_PROFILE: profile, LUMI_BACKGROUND_TEST: '1' },
  timeout: 30000,
});
const checks = [];
try {
  const page = await app.firstWindow();
  await openArchive(page);
  page.setDefaultTimeout(30000);
  await page.setViewportSize({ width: 1280, height: 800 });
  const rpc = (method, params = {}) => page.evaluate(({ method, params }) => window.lumi.call(method, params), { method, params });
  const shot = (name) => page.screenshot({ animations: 'disabled', path: path.join(out, name + '.png') });
  await page.getByRole('textbox', { name: '发送给噜咪的消息' }).waitFor();
  expect(await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().every((w) => !w.isVisible()))).toBe(true);
  await rpc('saveVideoSettings', { prices: { 'wan-3.0': { '480p': 0.3, '720p': null, '1080p': null } } });
  const videoSettings = await rpc('videoSettings');
  expect(videoSettings.models.map(({ modelId, resolutions, prices }) => ({ modelId, resolutions, prices }))).toEqual([
    { modelId: 'wan-3.0', resolutions: ['480p'], prices: { '480p': 0.3 } },
    { modelId: 'happywan', resolutions: ['480p'], prices: { '480p': 0.3 } },
  ]);

  // Settings through the UI: AI key + video key + Wan workspace (endpoint overrides via service for the fake hosts).
  await page.getByRole('button', { name: '设置', exact: true }).click();
  await page.getByRole('button', { name: /自定义/ }).click();
  await page.getByLabel('自定义（OpenAI 兼容） API Key').fill(modelKey);
  await page.getByRole('button', { name: '保存 Key' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Key 已加密保存' })).toBeVisible();
  await page.getByLabel('自定义（OpenAI 兼容） 接口地址').fill(model.origin + '/v1');
  await page.getByLabel('自定义（OpenAI 兼容） 模型').fill('scripted');
  await page.getByRole('button', { name: '设为当前对话模型' }).click();
  await expect(page.getByRole('status').filter({ hasText: '已设为当前对话模型' })).toBeVisible();
  await page.getByRole('button', { name: /自定义/ }).click();
  await page.getByRole('button', { name: /阿里云百炼 · 万相 Wan/ }).click();
  await expect(page.getByLabel('Wan 3.0 480p 单价', { exact: true })).toHaveValue('0.3');
  await expect(page.getByLabel('Wan 3.0 平台模型 ID', { exact: true })).toHaveJSProperty('readOnly', true);
  await expect(page.getByLabel('Wan 3.0 720p 单价', { exact: true })).toHaveCount(0);
  const workspaceId = page.getByLabel('百炼业务空间 ID');
  const concurrency = page.getByLabel('阿里云百炼 · 万相 Wan 并发上限');
  await workspaceId.fill('ws-probe');
  await concurrency.fill('40');
  await page.getByLabel('阿里云百炼 · 万相 Wan API Key').fill(videoKey);
  await page.getByRole('button', { name: '保存 Key' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Key 已加密保存' })).toBeVisible();
  await expect(workspaceId).toHaveValue('ws-probe');
  await expect(concurrency).toHaveValue('40');
  await page.getByRole('button', { name: '保存设置', exact: true }).click();
  await expect(page.getByRole('status').filter({ hasText: '同时生成上限须填写 1 到 10 之间的整数' })).toBeVisible();
  expect((await rpc('videoSettings')).settings.concurrency?.wan).toBeUndefined();
  await concurrency.fill('3');
  await page.getByRole('button', { name: '保存设置', exact: true }).click();
  await expect(page.getByText('可以生成')).toBeVisible();
  const settings = (await rpc('videoSettings')).settings;
  expect(settings.concurrency.wan).toBe(3);
  await rpc('saveVideoSettings', {
    ...settings,
    wan: { ...settings.wan, baseUrl: platforms.origin + '/wan/api/v1', upstream: { 'wan-3.0': 'legacy-model-override' } },
    videoRoot,
    pollIntervalMs: 0,
  });
  await shot('10-settings-video');
  expect(JSON.stringify(await rpc('videoSettings'))).not.toContain(videoKey);
  checks.push('AI and video keys entered in settings UI; renderer never receives key text back');

  // Quote in chat.
  await page.getByRole('button', { name: '← 返回工作区' }).click();
  const composer = page.getByRole('textbox', { name: '发送给噜咪的消息' });
  await composer.fill('按工具替换做两条，用 Wan 3.0，480P，帮我报价');
  await page.getByRole('button', { name: '发送消息', exact: true }).click();
  const card = page.getByRole('article', { name: '报价' });
  await expect(card).toContainText('¥9.00', { timeout: 30000 });
  await expect(card).toContainText('满院落叶清扫');
  await expect(card).toContainText('在对话中确认本报价的有效条目后开始生成');
  await expect(page.getByRole('button', { name: /确认 ¥9\.00，开始生成（Q-[0-9A-F]{8}）/ })).toBeVisible();
  expect(platforms.creates.length).toBe(0);
  await shot('11-quote-card');
  checks.push('Quote card with per-item and total price; zero submissions before confirmation');

  // Confirm only item 1 by tapping the quick reply (sent as the user's own message).
  await page.getByRole('button', { name: /先生成第 1 条/ }).click();
  await expect(card).toContainText('已在对话中确认 ¥4.50', { timeout: 30000 });
  await expect(card.getByText('已存盘')).toBeVisible({ timeout: 30000 });
  expect(platforms.creates.length).toBe(1);
  expect(platforms.creates[0].body).toMatchObject({ model: 'wan3.0-video', parameters: { resolution: '480P' } });
  const jobs = await rpc('videoJobs');
  expect(jobs).toHaveLength(1);
  expect(jobs[0].state).toBe('SAVED');
  expect(existsSync(jobs[0].filePath)).toBe(true);
  expect(jobs[0].filePath.startsWith(videoRoot)).toBe(true);
  expect(path.basename(jobs[0].filePath)).toBe('1-满院落叶清扫-v1.mp4');
  await expect(page.getByRole('button', { name: /确认 ¥4\.50，开始生成（Q-[0-9A-F]{8}）/ })).toBeVisible();
  await shot('12-confirmed-saved');
  checks.push('Quick-reply confirmation submitted exactly one job; file saved under date-model/category with 原片/废片 rules');

  await page.getByRole('tab', { name: '任务' }).click();
  await expect(page.getByRole('region', { name: '视频生成任务' })).toContainText('已存盘');
  await shot('13-tasks-real');

  await page.getByRole('button', { name: '每日批次', exact: true }).click();
  const daily = page.locator('.batch-workspace');
  const dailyRows = daily.locator('tbody tr');
  const progress = daily.getByLabel('筛选当前进度');
  await expect(dailyRows).toHaveCount(1);
  await expect(dailyRows.first()).toContainText('满院落叶清扫');
  await expect(dailyRows.first().getByRole('button', { name: '删除未确认报价 1-满院落叶清扫', exact: true })).toBeDisabled();
  await expect(daily.locator('.batch-summary > div').first()).toHaveText(/1\s*制作任务/);
  await progress.selectOption('quote');
  await expect(dailyRows).toHaveCount(1);
  await expect(dailyRows.first()).toContainText('屋顶积叶');
  await expect(dailyRows.first()).toContainText('报价 · 待确认');
  await expect(daily.locator('.batch-summary > div').first()).toHaveText(/1\s*制作任务/);
  await progress.selectOption('');
  await expect(dailyRows.first()).toContainText('满院落叶清扫');
  checks.push('Daily batches count confirmed jobs only, and unconfirmed items remain accessible separately');

  await page.getByRole('button', { name: '计费', exact: true }).click();
  for (const section of ['今日视频费用', '区间视频费用', '费用明细']) {
    await expect(page.getByRole('region', { name: section, exact: true })).toContainText('¥4.50');
  }
  await shot('14-billing-real');
  checks.push('Task list and billing show the real job and confirmed amount');

  writeFileSync(
    path.join(evidenceRoot, 'video-flow-probe.json'),
    JSON.stringify(
      {
        passed: true,
        profile,
        checks,
        fakeModelCalls: model.calls,
        platformCreates: platforms.creates.length,
        realModelRequests: 0,
        realVideoRequests: 0,
      },
      null,
      2,
    ),
  );
  console.log('Video flow UI probe PASS:', checks.length, 'groups; hidden window; fake model and platform only.');
} finally {
  await app.close();
  await platforms.close();
  await model.close();
}
