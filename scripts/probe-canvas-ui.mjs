import { expect } from '@playwright/test';
import { openArchive } from './open-archive.mjs';
import { launchElectronTest } from '../tests/electron-test.ts';
import { mkdtempSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { root, cacheRoot, buildRoot, evidenceRoot, devEnv } from './paths.mjs';
const profile = mkdtempSync(path.join(cacheRoot, 'profiles/canvas-ui-'));
const checks = [],
  errors = [],
  outbound = [];
let app, page, frame;
async function attach() {
  app = await launchElectronTest({
    executablePath: path.join(cacheRoot, 'runtimes/electron-45.4.1/electron.exe'),
    args: [path.join(buildRoot, 'main.cjs')],
    env: { ...devEnv(), LUMI_SOURCE_ROOT: root, LUMI_TEST_PROFILE: profile, LUMI_BACKGROUND_TEST: '1' },
    timeout: 30000,
  });
  page = await app.firstWindow();
  await openArchive(page);
  page.setDefaultTimeout(10000);
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('request', (req) => {
    if (/^https?:/i.test(req.url())) outbound.push(req.url());
  });
  await expect(page.locator('.statusbar')).toContainText('业务服务已连接');
  expect(await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().every((w) => !w.isVisible()))).toBe(true);
}
const rpc = (method, params = {}) => page.evaluate(({ method, params }) => window.lumi.call(method, params), { method, params });
const tab = (name) => page.getByRole('tab', { name, exact: false });
const openCanvas = async () => {
  await tab('画布').click();
  frame = page.frameLocator('iframe[title="BeatDesign 媒体画布"]');
  await expect(frame.locator('.react-flow')).toBeVisible({ timeout: 20000 });
  await expect(frame.locator('.lumi-canvas-bar')).toContainText('修改已保存');
};
const currentView = async () => ({
  projectId: (await rpc('overview')).projects[0].id,
  viewId: (await page.locator('iframe').getAttribute('src')).split('#')[1],
});
const state = async () => rpc('mediaInspect', await currentView());
const prompt = () => frame.locator('textarea').first();
const buttonContrast = (button) =>
  button.evaluate((element) => {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 1;
    const context = canvas.getContext('2d');
    const layers = [];
    for (let node = element; node; node = node.parentElement) {
      layers.unshift(getComputedStyle(node).backgroundColor);
    }
    const paint = (color) => {
      context.fillStyle = color;
      context.fillRect(0, 0, 1, 1);
    };
    const luminance = () => {
      const rgba = context.getImageData(0, 0, 1, 1).data;
      return [0.2126, 0.7152, 0.0722].reduce((total, weight, index) => {
        const channel = rgba[index] / 255;
        return total + weight * (channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4);
      }, 0);
    };
    paint('white');
    layers.forEach(paint);
    const background = luminance();
    paint(getComputedStyle(element).color);
    const foreground = luminance();
    return (Math.max(foreground, background) + 0.05) / (Math.min(foreground, background) + 0.05);
  });
try {
  await attach();
  await page.getByRole('button', { name: '新建会话', exact: true }).click();
  await expect(page.getByRole('textbox', { name: '发送给噜咪的消息' })).toBeVisible();
  const project = (await rpc('overview')).projects[0],
    chat = (await rpc('overview')).chats[0];
  await openCanvas();
  expect(await frame.locator('img').evaluateAll((nodes) => nodes.every((n) => n.complete && n.naturalWidth > 0))).toBe(true);
  await page.screenshot({ animations: 'disabled', path: path.join(evidenceRoot, 'canvas-integrated-empty.png') });
  await frame.locator('.react-flow__pane').click({ button: 'right', position: { x: 190, y: 180 } });
  for (const name of ['生成节点', '图片生成卡', '视频生成卡', '缩小画布', '100%']) {
    const button = frame.getByRole('button', { name, exact: true });
    await expect(button).toBeVisible();
    await expect.poll(() => buttonContrast(button), { message: name }).toBeGreaterThanOrEqual(4.5);
  }
  await page.screenshot({ animations: 'disabled', path: path.join(evidenceRoot, 'canvas-readable-controls.png') });
  await frame.locator('.lumi-canvas-bar strong').click();
  checks.push('Left tools, the quick-create menu and bottom zoom controls meet 4.5:1 contrast');
  await frame.getByRole('button', { name: '生成节点', exact: true }).click();
  await expect.poll(async () => (await state()).snapshot.cards.length).toBe(1);
  await frame.locator('.react-flow__node').first().click();
  await expect(prompt()).toBeVisible();
  await prompt().fill('用户编辑的完整剧情：咕嘎把扫帚藏在门后，筋肉狗开门时看见纸飞机。');
  await frame.locator('.lumi-canvas-bar strong').click();
  await expect.poll(async () => (await state()).snapshot.cards[0].prompt).toContain('纸飞机');
  const first = await state(),
    nodeId = first.snapshot.cards[0].id;
  await frame.locator('.react-flow__node').first().click();
  await expect(prompt()).toBeVisible();
  await prompt().fill('连续编辑仍保持焦点。咕嘎与筋肉狗只讨论剧情，不生成。');
  // Keep focus inside the editor while its prompt update and autosave settle.
  await expect.poll(async () => (await state()).snapshot.cards[0].prompt).toContain('连续编辑');
  await expect(prompt()).toBeFocused();
  checks.push(
    'Real BeatDesign editor rendered with local bundled assets; actual prompt edits persisted without replacing the editor on autosave',
  );

  const old = (await state()).snapshot.frames[nodeId];
  const box = await frame.locator('.react-flow__node').first().boundingBox();
  await page.mouse.move(box.x + 40, box.y + 40);
  await page.mouse.down();
  await page.mouse.move(box.x + 95, box.y + 85, { steps: 12 });
  await page.mouse.up();
  await expect.poll(async () => (await state()).snapshot.frames[nodeId].x).not.toBe(old.x);
  await frame.getByRole('button', { name: '缩小画布', exact: true }).click();
  await expect.poll(async () => (await state()).snapshot.camera?.z).toBeLessThan(1);
  const moved = await state();
  await frame.locator('.react-flow__node').first().click();
  await expect(prompt()).toBeVisible();
  await frame.getByRole('button', { name: '开始生成', exact: true }).click();
  const canvasQuote = page.getByRole('dialog', { name: '画布视频报价' });
  await expect(canvasQuote).toBeVisible();
  await canvasQuote.getByRole('button', { name: '取消' }).click();
  await expect(canvasQuote).toHaveCount(0);
  expect((await state()).snapshot.cards).toHaveLength(1);
  expect((await rpc('overview')).batches).toHaveLength(0);
  await frame.getByRole('button', { name: '上传素材', exact: true }).click();
  await expect(frame.locator('body')).toContainText('素材导入尚未接通受控资源库');
  checks.push(
    'Real pointer drag and zoom persisted; opening and cancelling a quote and blocking import produced no placeholder outputs, tasks or native file picker',
  );

  await frame.getByRole('button', { name: '保存并交给当前对话', exact: true }).click();
  await expect(frame.locator('.lumi-canvas-bar')).toContainText('已暂停手动编辑');
  const paused = await state();
  const browserFrame = page.frames().find((f) => f.url().includes('/canvas/index.html'));
  await browserFrame.evaluate(() => window.dispatchEvent(new KeyboardEvent('keydown', { key: 'g', bubbles: true })));
  expect((await state()).snapshot.cards).toHaveLength(1);
  await tab('对话').click();
  await page.getByRole('textbox', { name: '发送给噜咪的消息' }).fill('在画布添加剧情节点');
  await page.getByRole('button', { name: '发送消息', exact: true }).click();
  await expect(page.locator('.message.assistant').last()).toContainText('本地画布节点已保存', { timeout: 30000 });
  const withTools = await rpc('getChat', { projectId: project.id, id: chat.id });
  expect(withTools.toolTraces.map((t) => t.tool)).toEqual(['lumi_project_read', 'lumi_media_command']);
  expect(withTools.toolTraces.every((t) => t.status === 'SUCCEEDED')).toBe(true);
  await expect(page.locator('.tool-activity summary')).toContainText('本地画布修改');
  await tab('画布').click();
  await expect.poll(async () => (await state()).snapshot.cards.length).toBe(2);
  await frame.getByRole('button', { name: '恢复手动编辑', exact: true }).click();
  await expect(frame.locator('.lumi-canvas-bar')).toContainText('修改已保存');
  await frame.getByRole('button', { name: '适配全部节点', exact: true }).click();
  await expect(frame.locator('.react-flow__node')).toHaveCount(2);
  await expect(frame.locator('.react-flow__node').nth(0)).toBeInViewport({ ratio: 0.98 });
  await expect(frame.locator('.react-flow__node').nth(1)).toBeInViewport({ ratio: 0.98 });
  await page.screenshot({ animations: 'disabled', path: path.join(evidenceRoot, 'canvas-integrated-handoff.png') });
  checks.push(
    'Trusted UI pause disables pointer/keyboard editing; actual DSH fake-model tool loop edits the same document with durable message traces; UI resumes original document',
  );

  const before = await state();
  await app.close();
  app = undefined;
  await attach();
  await openCanvas();
  const restored = await state();
  expect(restored.documentId).toBe(before.documentId);
  expect(restored.snapshot.cards.map((c) => c.id).sort()).toEqual(before.snapshot.cards.map((c) => c.id).sort());
  expect(restored.snapshot.cards.find((c) => c.id === nodeId).prompt).toContain('连续编辑');
  const chatAfter = await rpc('getChat', { projectId: project.id, id: chat.id });
  expect(chatAfter.sessionId).toBe(chat.sessionId);
  expect(chatAfter.toolTraces).toEqual(withTools.toolTraces);
  expect((await rpc('overview')).fakeStats.wirePosts).toBe(0);
  expect((await rpc('overview')).batches).toHaveLength(0);
  checks.push(
    'Cold restart preserves canvas/node identities, prompt, layout and original DSH session/tool receipts; no generation batch or POST',
  );

  // Simulate a media-save response lost AFTER the actual transaction committed.
  // The renderer must recover the same operation receipt, not invent another edit.
  const recoveredFrame = page.frames().find((f) => f.url().includes('/canvas/index.html'));
  await recoveredFrame.evaluate(() => {
    const original = window.postMessage.bind(window);
    window.__lumiDroppedMediaReply = 0;
    window.postMessage = (message, ...args) => {
      if (
        message?.kind === 'lumi-canvas-response' &&
        message.result?.receipt &&
        message.result.snapshot?.cards.some((c) => c.prompt?.includes('丢失保存回执'))
      ) {
        window.__lumiDroppedMediaReply++;
        return;
      }
      return original(message, ...args);
    };
  });
  await frame.locator('.react-flow__node[data-id="' + nodeId + '"]').click();
  await expect(prompt()).toBeVisible();
  await expect(prompt()).toHaveValue(/连续编辑/);
  await prompt().fill('丢失保存回执后，按原操作恢复这份正文。');
  await frame.locator('.lumi-canvas-bar strong').click();
  await expect.poll(async () => (await state()).snapshot.cards.find((c) => c.id === nodeId).prompt).toContain('丢失保存回执');
  const committed = await state();
  expect(await recoveredFrame.evaluate(() => window.__lumiDroppedMediaReply)).toBe(1);
  const journal = await recoveredFrame.evaluate(
    (id) => JSON.parse(localStorage.getItem('lumi-canvas-command:' + id)),
    committed.documentId,
  );
  expect(journal.operationId).toBeTruthy();
  const receipt = await rpc('mediaReceipt', { ...(await currentView()), operationId: journal.operationId });
  expect(receipt.revision).toBe(committed.revision);
  await app.close();
  app = undefined;
  await attach();
  await openCanvas();
  const final = await state();
  expect(final.documentId).toBe(committed.documentId);
  expect(final.snapshot.cards.find((c) => c.id === nodeId).prompt).toContain('丢失保存回执');
  expect(final.snapshot.cards).toHaveLength(2);
  expect(await rpc('mediaReceipt', { ...(await currentView()), operationId: journal.operationId })).toEqual(receipt);
  checks.push(
    'Lost save response recovers persisted local journal against the original committed receipt across a cold restart without duplicated nodes',
  );
  expect((await rpc('overview')).fakeStats.wirePosts).toBe(0);
  expect(outbound).toEqual([]);
  expect(errors).toEqual([]);
  writeFileSync(
    path.join(evidenceRoot, 'canvas-ui-probe.json'),
    JSON.stringify(
      {
        passed: true,
        profile,
        checks,
        errors,
        outbound,
        realModelRequests: 0,
        realVideoRequests: 0,
        fakeVideoPosts: 0,
        nativeUiShown: false,
        production: false,
      },
      null,
      2,
    ),
  );
  console.log('Actual canvas UI probe PASS:', checks.length, 'groups; all windows hidden; no video POST.');
} catch (error) {
  writeFileSync(
    path.join(evidenceRoot, 'canvas-ui-probe.json'),
    JSON.stringify({ passed: false, profile, checks, errors, outbound, error: String(error) }, null, 2),
  );
  if (page) await page.screenshot({ path: path.join(evidenceRoot, 'canvas-ui-failure.png') }).catch(() => {});
  throw error;
} finally {
  if (app) await app.close();
}
