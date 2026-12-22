import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { createConnection } from 'node:net';
import path from 'node:path';
import { createInterface } from 'node:readline';
import { expect } from '@playwright/test';
import { openArchive } from './open-archive.mjs';
import { launchElectronTest } from '../tests/electron-test.ts';
import { FakeVideoPlatforms } from '../tests/fakes/video-platforms.ts';
import { buildRoot, cacheRoot, devEnv, evidenceRoot, root } from './paths.mjs';

const profile = mkdtempSync(path.join(cacheRoot, 'profiles/mcp-'));
const connectionFile = path.join(profile, 'mcp', 'connection.json');
const bridge = path.join(root, 'integrations/mcp/lumi-mcp.mjs');
const withCut = process.argv.includes('--qc-cut');
const closeAndRecover = process.argv.includes('--close-recovery') || process.argv.includes('--background');
let video = readFileSync(path.join(root, 'vendor/beatdesign/tests/fixtures/tiny-black.mp4'));
const fakeKey = 'wan-' + randomUUID();
let platforms;
const stdio = spawn(process.execPath, [bridge, '--connection', connectionFile], { windowsHide: true });
const responses = createInterface({ input: stdio.stdout });
const pending = new Map();
let id = 0;
let app;
stdio.stderr.on('data', (chunk) => process.stderr.write(chunk));
responses.on('line', (line) => {
  const message = JSON.parse(line);
  pending.get(message.id)?.(message);
});
function request(method, params) {
  const requestId = ++id;
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      pending.delete(requestId);
      reject(new Error('MCP probe timed out: ' + method));
    }, 15000);
    pending.set(requestId, (message) => {
      clearTimeout(timer);
      pending.delete(requestId);
      resolve(message);
    });
    stdio.stdin.write(JSON.stringify({ jsonrpc: '2.0', id: requestId, method, params }) + '\n');
  });
}
async function tool(name, args) {
  const reply = await request('tools/call', { name, arguments: args });
  expect(reply.error).toBeUndefined();
  expect(reply.result.isError, reply.result.content[0].text).toBeUndefined();
  return JSON.parse(reply.result.content[0].text);
}
function testWrongToken(pipe) {
  return new Promise((resolve, reject) => {
    const socket = createConnection(pipe);
    const timer = setTimeout(() => socket.destroy(new Error('MCP_BAD_TOKEN_TIMEOUT')), 5000);
    socket.once('connect', () => socket.write(JSON.stringify({ type: 'hello', token: '0'.repeat(64) }) + '\n'));
    socket.once('data', () => socket.destroy(new Error('MCP_BAD_TOKEN_ACCEPTED')));
    socket.on('error', (error) => {
      if (error.code !== 'ECONNRESET' && error.code !== 'EPIPE') reject(error);
    });
    socket.once('close', () => {
      clearTimeout(timer);
      resolve();
    });
  });
}

async function recordCutFixture(page) {
  const bytes = await page.evaluate(async () => {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 64;
    const context = canvas.getContext('2d');
    const stream = canvas.captureStream(20);
    const candidates = ['video/mp4;codecs=avc1.42001f', 'video/mp4'];
    const mimeType = candidates.find((type) => MediaRecorder.isTypeSupported(type));
    if (!mimeType) throw new Error('QC_TEST_MP4_ENCODER_UNAVAILABLE');
    const recorder = new MediaRecorder(stream, { mimeType });
    const chunks = [];
    recorder.addEventListener('dataavailable', (event) => chunks.push(event.data));
    const stopped = new Promise((resolve, reject) => {
      recorder.addEventListener('stop', resolve, { once: true });
      recorder.addEventListener('error', reject, { once: true });
    });
    const paint = (color) => {
      context.fillStyle = color;
      context.fillRect(0, 0, 64, 64);
    };
    const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
    recorder.start();
    try {
      for (let frame = 0; frame < 44; frame += 1) {
        paint(frame < 20 ? '#000' : '#fff');
        await wait(50);
      }
    } finally {
      recorder.stop();
    }
    await stopped;
    for (const track of stream.getTracks()) track.stop();
    return Array.from(new Uint8Array(await new Blob(chunks).arrayBuffer()));
  });
  return Buffer.from(bytes);
}

const checks = [];
try {
  const init = await request('initialize', {
    protocolVersion: '2025-11-25',
    capabilities: {},
    clientInfo: { name: 'codex-mcp-client', version: 'probe' },
  });
  expect(init.result).toMatchObject({
    protocolVersion: '2025-11-25',
    capabilities: { tools: {} },
    serverInfo: { name: 'lumi-workbench', version: expect.any(String) },
  });
  stdio.stdin.write(JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized' }) + '\n');
  expect(await request('ping')).toMatchObject({ result: {} });
  expect((await request('unknown')).error.code).toBe(-32601);
  expect((await request('tools/list')).error.message).toContain('请先打开工作台');
  checks.push('MCP 握手、标准错误和工作台关闭时的提示');

  const launch = () =>
    launchElectronTest({
      executablePath: path.join(cacheRoot, 'runtimes/electron-45.4.1/electron.exe'),
      args: [path.join(buildRoot, 'main.cjs')],
      env: { ...devEnv(), LUMI_SOURCE_ROOT: root, LUMI_TEST_PROFILE: profile, LUMI_BACKGROUND_TEST: '1' },
      timeout: 30000,
    });
  app = await launch();
  let page = await app.firstWindow();
  await openArchive(page);
  if (withCut) video = await recordCutFixture(page);
  platforms = await new FakeVideoPlatforms(fakeKey, video).start();
  if (closeAndRecover) platforms.succeedAfterPolls = Number.POSITIVE_INFINITY;
  const rpc = (method, params = {}) => page.evaluate(({ method, params }) => window.lumi.call(method, params), { method, params });
  expect(await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().every((window) => !window.isVisible()))).toBe(true);
  await expect.poll(() => existsSync(connectionFile)).toBe(true);
  const connection = JSON.parse(readFileSync(connectionFile, 'utf8'));
  await testWrongToken(connection.pipe);
  const list = await request('tools/list');
  expect(list.result.tools.map((entry) => entry.name)).toEqual([
    'lumi_guide',
    'lumi_projects',
    'lumi_material_read',
    'lumi_reference_import',
    'lumi_video_models',
    'lumi_quote_create',
    'lumi_quote_confirm',
    'lumi_video_status',
    'lumi_video_qc',
    'lumi_video_title_set',
    'lumi_video_cover_set',
    'lumi_publish_strategy',
    'lumi_episodes_list',
    'lumi_episode_upsert',
    'lumi_episode_quote',
    'lumi_episode_compose',
  ]);
  const { properties } = list.result.tools.find(({ name }) => name === 'lumi_quote_create').inputSchema;
  expect(properties.modelId.enum).toEqual(['wan-3.0', 'happywan']);
  expect(properties.resolution.enum).toEqual(['480p']);
  const { models } = await tool('lumi_video_models', {});
  expect(models.map(({ modelId, resolutions }) => ({ modelId, resolutions }))).toEqual([
    { modelId: 'wan-3.0', resolutions: ['480p'] },
    { modelId: 'happywan', resolutions: ['480p'] },
  ]);
  const incompatible = await request('tools/call', {
    name: 'lumi_quote_create',
    arguments: {
      modelId: 'seedance-2.0',
      resolution: '480p',
      items: [{ title: '验证固定规格', storyId: 'tool-replace', prompt: '测试', durationSeconds: 5, aspectRatio: '9:16', roles: [] }],
    },
  });
  expect(incompatible.result).toMatchObject({ isError: true, content: [{ text: expect.stringContaining('阿里云百炼 480p') }] });
  checks.push('关闭时启动的接入脚本在工作台打开后能列出全部工具，管道拒绝错误令牌，报价仅接受阿里云百炼 480p 模型');

  await rpc('setVideoKey', { channel: 'wan', key: fakeKey });
  await rpc('saveVideoSettings', {
    wan: { baseUrl: platforms.origin + '/wan/api/v1' },
    videoRoot: path.join(profile, 'videos'),
    pollIntervalMs: 0,
  });
  await page.getByRole('button', { name: '设置', exact: true }).click();
  const limit = page.getByRole('textbox', { name: '每日生成上限（元，留空不限）' });
  await limit.fill('8.25');
  await page.getByRole('button', { name: '保存上限' }).click();
  await expect.poll(async () => (await rpc('videoSettings')).settings.dailyLimitFen).toBe(825);
  await page.getByRole('button', { name: '外部 AI 接入' }).click();
  for (const client of ['Codex', 'Claude Code', 'Gemini CLI']) {
    await expect(page.getByRole('button', { name: '复制 ' + client + ' 配置' })).toBeVisible();
  }
  await expect(page.locator('.external-command').first()).toContainText('codex mcp add lumi --');
  await expect(page.locator('.external-command').first()).toContainText(connectionFile);
  await expect(page.locator('.external-command').first()).not.toContainText(connection.token);
  await page.getByRole('button', { name: '← 返回工作区' }).click();
  checks.push('设置显示三类接入配置，保存以分为单位的上限');

  const quote = await tool('lumi_quote_create', {
    modelId: 'wan-3.0',
    resolution: '480p',
    items: [
      {
        title: '外部 AI 测试片',
        storyId: 'tool-replace',
        prompt: '15秒，竖屏。筋肉狗换上清扫车，和咕嘎一起完成落叶清扫。',
        durationSeconds: 15,
        aspectRatio: '9:16',
        roles: ['guga', 'muscle-dog'],
      },
    ],
  });
  expect(platforms.creates).toHaveLength(0);
  await page.getByRole('button', { name: 'Codex · 外部 AI', exact: true }).click();
  let card = page.getByRole('article', { name: '报价' });
  await expect(card).toContainText('¥4.50');
  await expect(card).toContainText('外部 AI 测试片');
  const refusal = await request('tools/call', { name: 'lumi_quote_confirm', arguments: { quoteId: quote.quoteId } });
  expect(refusal.result).toMatchObject({
    isError: true,
    content: [{ type: 'text', text: expect.stringContaining('MCP_INVALID_ARGUMENTS') }],
  });
  expect(platforms.creates).toHaveLength(0);
  const result = await tool('lumi_quote_confirm', { quoteId: quote.quoteId, userConfirmation: '费用4.50元我确认，开始生成' });
  expect(result).toMatchObject({ confirmed: true, amount: '¥4.50' });
  if (closeAndRecover) {
    await expect
      .poll(
        async () => {
          const response = await tool('lumi_video_status', { quoteId: quote.quoteId });
          return ['ACCEPTED', 'RUNNING'].includes(response.quotes[0].jobs[0].state);
        },
        { timeout: 20000 },
      )
      .toBe(true);
    const process = app.process();
    await app.evaluate(({ BrowserWindow }) => {
      const main = BrowserWindow.getAllWindows().find((window) => window.getTitle().includes('噜咪工作台'));
      if (!main) throw new Error('MAIN_WINDOW_MISSING');
      setTimeout(() => main.close(), 50);
    });
    await expect.poll(() => process.exitCode, { timeout: 15000 }).toBe(0);
    await expect.poll(() => existsSync(connectionFile)).toBe(false);
    platforms.succeedAfterPolls = 0;
    app = await launch();
    page = await app.firstWindow();
    await openArchive(page);
    await page.getByRole('button', { name: 'Codex · 外部 AI', exact: true }).click();
    card = page.getByRole('article', { name: '报价' });
  }
  await expect(card.getByText('已存盘')).toBeVisible({ timeout: 30000 });
  expect(platforms.creates).toHaveLength(1);
  const status = await tool('lumi_video_status', { quoteId: quote.quoteId });
  const job = status.quotes[0].jobs[0];
  expect(job.state).toBe('SAVED');
  expect(readFileSync(job.file).equals(video)).toBe(true);
  if (closeAndRecover) checks.push('关闭主窗口使工作台和本机连接退出，重开后查询原任务并收片');
  await expect.poll(async () => (await tool('lumi_video_qc', { jobId: job.id })).state, { timeout: 20000 }).toBe('DONE');
  const qc = await tool('lumi_video_qc', { jobId: job.id });
  if (withCut) {
    expect(qc.result.cuts).toHaveLength(1);
    expect(qc.result.cuts[0]).toBeGreaterThanOrEqual(0.75);
    expect(qc.result.cuts[0]).toBeLessThanOrEqual(1.5);
    expect(qc.result.technical).toMatchObject({ width: 64, height: 64, hasAudio: false });
  } else {
    expect(qc.result).toMatchObject({ cuts: [], technical: { width: 32, height: 32, fps: 24, hasAudio: false } });
    expect(qc.result.technical.durationSeconds).toBeCloseTo(2 / 24);
  }
  expect(readFileSync(qc.result.contactSheet).subarray(1, 4).toString('ascii')).toBe('PNG');
  await expect(card).toContainText(withCut ? '检测到切镜 1 处' : '未发现切镜');
  checks.push('从外部报价到原话确认再到成片存盘，会话内能直接查看报价卡');

  await tool('lumi_video_title_set', { jobId: job.id, title: 'AI 发布标题' });
  await expect(card).toContainText('AI 发布标题');
  await card.getByRole('button', { name: '编辑发布标题' }).click();
  await card.getByRole('textbox', { name: '发布标题' }).fill('人工发布标题');
  await card.getByRole('button', { name: '保存标题' }).click();
  await expect(card).toContainText('人工发布标题');
  expect(await tool('lumi_video_title_set', { jobId: job.id, title: '覆盖尝试' })).toMatchObject({
    title: '人工发布标题',
    source: 'user',
  });

  await tool('lumi_video_cover_set', { jobId: job.id, second: 0 });
  const coverFile = path.join(path.dirname(job.file), '1-封面.jpg');
  await expect.poll(() => existsSync(coverFile), { timeout: 20000 }).toBe(true);
  const cover = readFileSync(coverFile);
  expect(cover.subarray(0, 3).toString('hex')).toBe('ffd8ff');
  await expect.poll(async () => card.getByAltText('成片封面').evaluate((img) => img.naturalWidth)).toBe(withCut ? 64 : 32);
  const repeat = await request('tools/call', { name: 'lumi_video_cover_set', arguments: { jobId: job.id, second: 0 } });
  expect(repeat.result).toMatchObject({
    isError: true,
    content: [{ type: 'text', text: expect.stringContaining('VIDEO_COVER_EXISTS_OR_PENDING') }],
  });
  expect(readFileSync(coverFile).equals(cover)).toBe(true);
  checks.push('标题保留人工定稿，封面按 <序号>-封面.jpg 命名并保留首张 JPG');

  await page.getByRole('button', { name: '设置', exact: true }).click();
  await page.getByRole('button', { name: '存放与资料' }).click();
  await expect(page.getByRole('textbox', { name: '账号名称 1', exact: true })).toHaveValue('汐奈汐奈奈');
  await expect(page.getByRole('textbox', { name: '账号名称 6', exact: true })).toHaveValue('有逻辑的华华');
  const accounts = page.getByRole('textbox', { name: /^账号名称 \d+$/ });
  await expect(accounts).toHaveCount(13);
  const next = (await accounts.count()) + 1;
  await page.getByRole('button', { name: '添加账号' }).click();
  await page.getByRole('textbox', { name: '账号名称 ' + next, exact: true }).fill('审核测试账号');
  await page.getByRole('textbox', { name: '文件名后缀 ' + next, exact: true }).fill('质检');
  await page.getByRole('button', { name: '保存账号' }).click();
  await expect(page.getByRole('status').filter({ hasText: '发布账号已保存' })).toBeVisible();
  await page.getByRole('button', { name: '← 返回工作区' }).click();
  await page.getByRole('tab', { name: '作品' }).click();
  const review = page.getByRole('region', { name: '成片审核' });
  const player = review.locator('video');
  await expect.poll(async () => player.evaluate((video) => video.readyState)).toBeGreaterThan(0);
  await review.getByRole('combobox', { name: '发布账号' }).selectOption({ label: '审核测试账号' });
  const approve = review.getByRole('button', { name: '通过并整理文件' });
  await expect(approve).toBeDisabled();
  await review.getByRole('checkbox', { name: '已看完' }).check();
  await review.getByRole('checkbox', { name: '已听' }).check();
  await approve.click();
  const newStem = path.parse(job.file).name + '-质检';
  const reviewedVideo = path.join(path.dirname(job.file), newStem + '.mp4');
  const reviewedCover = path.join(path.dirname(job.file), '1-封面-质检.jpg');
  await expect(review).toContainText('审核通过，已按账号整理文件。');
  expect(readFileSync(reviewedVideo).equals(video)).toBe(true);
  expect(readFileSync(reviewedCover).equals(cover)).toBe(true);
  expect(existsSync(coverFile)).toBe(false);
  await review.getByRole('checkbox', { name: '已听' }).uncheck();
  await review.getByRole('button', { name: '废弃', exact: true }).click();
  await review.getByRole('button', { name: '确认废弃' }).click();
  await expect(review).toContainText('成片已移入废片目录。');
  expect(readFileSync(path.join(path.dirname(job.file), '废片', newStem + '.mp4')).equals(video)).toBe(true);
  expect(readFileSync(path.join(path.dirname(job.file), '废片', '1-封面.jpg')).equals(cover)).toBe(true);
  await review.getByText('检查记录', { exact: true }).click();
  await expect(review.getByText(/移入废片.*声音未核/)).toBeVisible();
  checks.push('作品审核可播放成片，人工检查后按账号命名，废片和派生封面一起归档');

  writeFileSync(
    path.join(evidenceRoot, 'mcp-probe.json'),
    JSON.stringify(
      {
        passed: true,
        checks,
        platformCreates: platforms.creates.length,
        realVideoRequests: 0,
      },
      null,
      2,
    ),
  );
  console.log('MCP UI probe PASS:', checks.length, 'groups; hidden window; fake platform only.');
} finally {
  stdio.stdin.end();
  if (app) await app.close();
  if (platforms) await platforms.close();
}
