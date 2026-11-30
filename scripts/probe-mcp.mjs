import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { createConnection } from 'node:net';
import path from 'node:path';
import { createInterface } from 'node:readline';
import { _electron as electron, expect } from '@playwright/test';
import { FakeVideoPlatforms } from '../tests/fakes/video-platforms.ts';
import { buildRoot, cacheRoot, devEnv, evidenceRoot, root } from './paths.mjs';

const profile = mkdtempSync(path.join(cacheRoot, 'profiles/mcp-'));
const connectionFile = path.join(profile, 'mcp', 'connection.json');
const bridge = path.join(root, 'integrations/mcp/lumi-mcp.mjs');
const video = readFileSync(path.join(root, 'vendor/beatdesign/tests/fixtures/tiny-black.mp4'));
const fakeKey = 'wan-' + randomUUID();
const platforms = await new FakeVideoPlatforms(fakeKey, video).start();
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

  app = await electron.launch({
    executablePath: path.join(cacheRoot, 'runtimes/electron-45.4.1/electron.exe'),
    args: [path.join(buildRoot, 'main.cjs')],
    env: { ...devEnv(), LUMI_SOURCE_ROOT: root, LUMI_TEST_PROFILE: profile, LUMI_BACKGROUND_TEST: '1' },
    timeout: 30000,
  });
  const page = await app.firstWindow();
  const rpc = (method, params = {}) => page.evaluate(({ method, params }) => window.lumi.call(method, params), { method, params });
  expect(await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().every((window) => !window.isVisible()))).toBe(true);
  await expect.poll(() => existsSync(connectionFile)).toBe(true);
  const connection = JSON.parse(readFileSync(connectionFile, 'utf8'));
  await testWrongToken(connection.pipe);
  const list = await request('tools/list');
  expect(list.result.tools.map((entry) => entry.name)).toEqual([
    'lumi_guide', 'lumi_projects', 'lumi_material_read', 'lumi_video_models',
    'lumi_quote_create', 'lumi_quote_confirm', 'lumi_video_status',
  ]);
  checks.push('关闭时启动的接入脚本在工作台打开后能列出七个工具，管道拒绝错误令牌');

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
    items: [{
      title: '外部 AI 测试片',
      storyId: 'tool-replace',
      prompt: '15秒，竖屏。筋肉狗换上清扫车，和咕嘎一起完成落叶清扫。',
      durationSeconds: 15,
      aspectRatio: '9:16',
      roles: ['guga', 'muscle-dog'],
    }],
  });
  expect(platforms.creates).toHaveLength(0);
  await page.getByRole('button', { name: 'Codex · 外部 AI', exact: true }).click();
  const card = page.getByRole('article', { name: '报价' });
  await expect(card).toContainText('¥4.50');
  await expect(card).toContainText('外部 AI 测试片');
  const refusal = await request('tools/call', { name: 'lumi_quote_confirm', arguments: { quoteId: quote.quoteId } });
  expect(refusal.result).toMatchObject({ isError: true, content: [{ type: 'text', text: expect.stringContaining('MCP_INVALID_ARGUMENTS') }] });
  expect(platforms.creates).toHaveLength(0);
  const result = await tool('lumi_quote_confirm', { quoteId: quote.quoteId, userConfirmation: '费用4.50元我确认，开始生成' });
  expect(result).toMatchObject({ confirmed: true, amount: '¥4.50' });
  await expect(card.getByText('已存盘')).toBeVisible({ timeout: 30000 });
  expect(platforms.creates).toHaveLength(1);
  const status = await tool('lumi_video_status', { quoteId: quote.quoteId });
  const job = status.quotes[0].jobs[0];
  expect(job.state).toBe('SAVED');
  expect(readFileSync(job.file).equals(video)).toBe(true);
  checks.push('从外部报价到原话确认再到成片存盘，会话内能直接查看报价卡');

  writeFileSync(path.join(evidenceRoot, 'mcp-probe.json'), JSON.stringify({
    passed: true, checks, platformCreates: platforms.creates.length, realVideoRequests: 0,
  }, null, 2));
  console.log('MCP UI probe PASS:', checks.length, 'groups; hidden window; fake platform only.');
} finally {
  stdio.stdin.end();
  if (app) await app.close();
  await platforms.close();
}
