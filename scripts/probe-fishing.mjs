import { expect } from '@playwright/test';
import { launchElectronTest } from '../tests/electron-test.ts';
import { mkdtempSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { buildRoot, cacheRoot, devEnv, evidenceRoot, root } from './paths.mjs';

const profile = mkdtempSync(path.join(cacheRoot, 'profiles/fishing-'));
const packaged = Boolean(process.env.LUMI_PROJECT_EXE);
const version = JSON.parse(readFileSync(path.join(root, 'package.json'), 'utf8')).version;
const launch = () =>
  launchElectronTest({
    executablePath: process.env.LUMI_PROJECT_EXE ?? path.join(cacheRoot, 'runtimes/electron-45.4.1/electron.exe'),
    args: packaged ? [] : [path.join(buildRoot, 'main.cjs')],
    env: { ...devEnv(), ...(packaged ? {} : { LUMI_SOURCE_ROOT: root }), LUMI_BACKGROUND_TEST: '1', LUMI_TEST_PROFILE: profile },
    timeout: 45000,
  });
let app = await launch();
const errors = [];
function silentWav(samples) {
  const data = Buffer.alloc(44 + samples * 2);
  data.write('RIFF');
  data.writeUInt32LE(36 + samples * 2, 4);
  data.write('WAVEfmt ', 8);
  data.writeUInt32LE(16, 16);
  data.writeUInt16LE(1, 20);
  data.writeUInt16LE(1, 22);
  data.writeUInt32LE(16000, 24);
  data.writeUInt32LE(32000, 28);
  data.writeUInt16LE(2, 32);
  data.writeUInt16LE(16, 34);
  data.write('data', 36);
  data.writeUInt32LE(samples * 2, 40);
  return data.toString('base64');
}
try {
  let p = await app.firstWindow();
  p.setDefaultTimeout(12000);
  p.on('pageerror', (e) => errors.push(e.message));
  const checkHidden = async () =>
    expect(await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().every((w) => !w.isVisible()))).toBe(true);
  const image = async (name) => {
    await checkHidden();
    await p.screenshot({
      animations: 'disabled',
      path: path.join(evidenceRoot, 'fishing-' + (packaged ? 'installed' : 'dev') + '-' + name + '.png'),
    });
  };
  const button = (name) => p.getByRole('button', { name, exact: true });
  const project = p.getByRole('combobox', { name: '当前制作项目' });
  const tab = (part) => p.locator('.ep-detail-tab').filter({ hasText: part });
  const rpc = (method, params) => p.evaluate(({ method, params }) => window.lumi.call(method, params), { method, params });
  const fish = 'fishing-hunter';
  const field = (label) => p.getByLabel(label, { exact: true });
  const modal = p.locator('.ep-detail-modal');
  const width = async (w, h) => {
    await p.setViewportSize({ width: w, height: h });
    expect(await p.locator('.workspace').evaluate((el) => el.scrollWidth <= el.clientWidth + 1)).toBe(true);
  };
  await expect(p.locator('.statusbar')).toContainText('业务服务已连接', { timeout: 35000 });
  await expect(p.locator('.brand .version')).toHaveText(version);
  await expect(project).toHaveValue(fish);
  await expect(p.locator('.fish-template')).toHaveCount(4);
  await expect(p.locator('.project-group,.composer-area')).toHaveCount(0);
  expect((await rpc('paths', {})).profile).toBe(profile);
  expect(await rpc('episodesList', { projectId: fish })).toHaveLength(0);
  await width(1440, 900);
  await image('home');
  await width(780, 760);
  await image('small');
  await width(1380, 870);
  const openLegacy = async () => {
    await p.getByText('分集管理与旧版工具', { exact: true }).click();
    await p.getByText('旧版手动起稿', { exact: true }).click();
  };
  await openLegacy();
  await button('批量选题').click();
  await expect(field('选题需求')).toHaveValue(/AI 整活剧情 10 条.*多人接力 5 条.*歌曲改编 5 条/);
  await p.getByRole('dialog', { name: '批量选题' }).getByRole('button', { name: '追钓断竿王' }).click();
  await expect(field('选题需求')).toHaveValue(/全部为追钓断竿王[\s\S]*fish-king/);
  await button('混合选题').click();
  await expect(field('选题需求')).toHaveValue(/4 条.*3 条.*3 条/);
  await p.getByLabel(/附上当前工作流/).check();
  await expect(field('选题需求')).toHaveValue(/批量选题与去重[\s\S]*谁先叫家长/);
  await p.getByLabel(/附上当前工作流/).uncheck();
  await expect(field('选题需求')).not.toHaveValue(/谁先叫家长/);
  await button('关闭选题').click();
  await button('剧情与资料').click();
  await p.getByText('往期分支与旧版配置', { exact: true }).click();
  await p.locator('.fr-archive .material-card.story').filter({ hasText: '连锁升级' }).click();
  await expect(p.getByLabel('资料全文')).toContainText('谁先叫家长');
  await button('分集制作').click();
  await openLegacy();
  const create = async (index, ending) => {
    await p.locator('.fish-template').nth(index).click();
    await p.getByLabel(/用示例/).check();
    await p.locator('.fish-dialog select').last().selectOption(ending);
    if (index === 0) {
      await expect(p.getByLabel(/同时带入/)).not.toBeChecked();
      await expect(p.locator('.fish-dialog')).toContainText('3 段 AI 分镜草稿');
    }
    await button('创建草稿').click();
    await expect(modal).toBeVisible();
  };
  await create(0, 'gameplay');
  await image('draft');
  await tab('合成与导出').click();
  await expect(modal).toContainText('待补实机');
  await field('实机录屏文件名').fill('示例一.mp4');
  await field('入点与出点').fill('1–7 秒');
  await tab('读本与字幕').click();
  await modal
    .locator('select')
    .filter({ has: p.locator('option[value="serial"]') })
    .selectOption('serial');
  await field('下集线索').fill('窗台上的亮片');
  await tab('分镜与视频').click();
  await button('+ 新增分镜').click();
  await p.locator('.ep-shot-prompt').fill('一条线绷紧，低机位跟拍岸边滑动的凳脚');
  await button('保存改动').click();
  await expect(modal).toContainText('已保存本集配置');
  await button('关闭详情').click();
  const before = (await rpc('episodesList', { projectId: fish }))[0];
  const pixel = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aF1sAAAAASUVORK5CYII=';
  const [asset] = await rpc('episodeAssetImport', { projectId: fish, fileName: 'preview.png', base64: pixel, displayName: '亮片小鱼' });
  const voiceIds = [];
  for (const [name, size] of [
    ['小鱼', 800],
    ['鱼妈', 1600],
  ]) {
    const voice = await rpc('episodeVoiceImport', { projectId: fish, name, fileName: 'silence.wav', base64: silentWav(size) });
    voiceIds.unshift(voice.id);
  }
  await rpc('episodeUpsert', { projectId: fish, id: before.id, title: before.title, assetIds: [asset.assetId], voiceAudioIds: voiceIds });
  await create(2, 'story');
  await tab('资产与配音').click();
  await modal.locator('.fish-inherit select').selectOption({ index: 1 });
  await expect(modal.locator('.fish-inherit')).toContainText('鱼妈 → 小鱼');
  await expect(modal.locator('.fish-portraits img')).toHaveCount(1);
  await p.getByLabel(/把线索填入/).check();
  await button('引用所选内容').click();
  await tab('读本与字幕').click();
  await expect(field('上集留下')).toHaveValue('窗台上的亮片');
  const currentModel = modal.locator('select').filter({ has: p.locator('option[value="wan-3.0"]') });
  await currentModel.selectOption('wan-3.0');
  await expect(modal).toContainText('Wan 3.0 不传入参考配音');
  await currentModel.selectOption('happywan');
  await button('保存改动').click();
  await expect(modal).toContainText('已保存本集配置');
  await button('关闭详情').click();
  await expect(p.locator('.ep-card')).toHaveCount(2);
  await expect(p.locator('.ep-card').first()).toContainText('实机待剪辑');
  const eps = await rpc('episodesList', { projectId: fish });
  expect(eps[1].linkedPrevEpisodeId).toBe(eps[0].id);
  expect(eps[1].shots).toHaveLength(0);
  expect(eps[1].voiceAudioIds).toEqual(voiceIds);
  expect(eps[1].assetIds).toEqual([asset.assetId]);
  expect(eps[0].shots).toHaveLength(1);
  expect(eps[0].fishing.next).toBe('窗台上的亮片');
  expect(eps[0].fishing.recording).toBe('示例一.mp4');
  const quote = p.getByRole('button', { name: /查看报价 · 已选/ });
  await expect(quote).toHaveCount(0);
  await p.locator('.ep-card-check input').first().check();
  await quote.click();
  await expect(p.locator('.ep-quote-confirm-card')).toContainText('1 段镜头');
  await expect(p.locator('.ep-quote-confirm-bar input')).toHaveValue('');
  await expect(p.locator('.ep-quote-confirm-bar button')).toBeDisabled();
  await expect(p.locator('.fish-checklist')).toContainText('连锁升级');
  await expect(p.locator('.ep-card').first()).toContainText('已报价 · 待确认');
  await expect(p.locator('.fish-checklist')).toContainText('Audio 1　鱼妈');
  await image('quote');
  await project.selectOption('fanying');
  await expect(p.locator('.ep-quote-confirm-card')).toHaveCount(0);
  await button('剧情与资料').click();
  for (const [id, n] of [
    ['fanying', 6],
    ['m0-synthetic-project', 5],
    ['fanying-qiyi', 1],
    [fish, 13],
  ]) {
    await project.selectOption(id);
    await expect(p.locator('.material-card.story')).toHaveCount(n);
    if (id !== fish) await expect(p.locator('.library-page')).not.toContainText('鱼家日常');
  }
  await expect(p.locator('.material-card.rules')).toHaveCount(9);
  await expect(p.locator('.fk-library .image')).toHaveCount(1);
  await button('角色参考').click();
  await expect(p.locator('.fk-library .story')).toHaveCount(0);
  await p.locator('.fk-library .image').click();
  await expect(p.locator('.fk-detail')).toContainText('亮片小鱼');
  await button('编辑角色要求').click();
  await field('角色备注').fill('临时库的试验角色');
  await button('保存角色要求').click();
  await expect(p.locator('.fk-detail')).toHaveCount(0);
  await p.locator('.fk-library .image').click();
  await expect(p.locator('.fk-detail')).toContainText('临时库的试验角色');
  await button('关闭角色参考').click();
  await button('全部资料').click();
  await image('materials');
  await button('工作流').click();
  await expect(p.locator('.workflow-page')).toContainText('核对选中镜头');
  await expect(p.locator('.fish-step')).toHaveCount(10);
  await image('workflow');
  await button('修改这一步').first().click();
  await expect(p.getByLabel('工作流节点画布')).toBeVisible();
  await button('查看步骤').click();
  await expect(p.locator('.fish-step')).toHaveCount(10);
  await button('切换明暗主题').click();
  await image('theme');
  await button('切换明暗主题').click();
  await project.selectOption('fanying-qiyi');
  await expect(p.locator('.workflow-page')).toContainText('提需求与选方向');
  await expect(p.locator('.workflow-page')).not.toContainText('核对选中镜头');
  await project.selectOption(fish);
  await button('分集制作').click();
  await expect(quote).toHaveCount(0);
  await expect(p.locator('.ep-card')).toHaveCount(2);
  await image('board');
  await openLegacy();
  await p.locator('.fish-template').nth(1).click();
  await p.getByLabel(/用示例/).check();
  await p.getByLabel(/同时带入/).check();
  await image('example');
  await button('创建草稿').click();
  await expect(modal).toBeVisible();
  await tab('分镜与视频').click();
  await expect(p.locator('.ep-shot-card')).toHaveCount(4);
  await expect(button('查看所选报价 · 0 镜')).toBeDisabled();
  await field('选取镜头 1').check();
  await field('选取镜头 3').check();
  await image('shots');
  await button('查看所选报价 · 2 镜').click();
  await expect(p.locator('.ep-quote-confirm-card')).toContainText('2 段镜头');
  await expect(p.locator('.fish-checklist')).toContainText('情绪反转');
  await expect(p.locator('.ep-quote-confirm-bar input')).toHaveValue('');
  await expect(p.locator('.ep-quote-confirm-bar button')).toBeDisabled();
  const made = (await rpc('episodesList', { projectId: fish }))[2];
  expect(made.voiceAudioIds).toEqual([]);
  expect(made.shots.map((s) => s.jobState)).toEqual(['QUOTED', null, 'QUOTED', null]);
  await button('暂不生成').click();
  await p.locator('.ep-card-title').nth(2).click();
  await field('片名').fill('临时修改');
  await button('关闭详情').click();
  await expect(modal).toContainText('未保存的改动');
  await button('继续编辑').click();
  await button('删除分集').click();
  await button('保留分集').click();
  await button('删除分集').click();
  await button('确认删除本集').click();
  await expect(p.locator('.ep-card')).toHaveCount(2);
  await expect(quote).toHaveCount(0);
  await button('会话与旧版').click();
  await expect(p.locator('.project-group')).toHaveCount(4);
  await button('分集制作').click();
  await expect(project).toHaveValue(fish);
  await checkHidden();
  expect(errors).toEqual([]);
  await app.close();
  app = await launch();
  p = await app.firstWindow();
  p.on('pageerror', (e) => errors.push(e.message));
  await expect(p.locator('.statusbar')).toContainText('业务服务已连接', { timeout: 35000 });
  await expect(p.locator('.studio-project')).toHaveValue(fish);
  await expect(p.locator('.ep-card')).toHaveCount(2);
  const after = await rpc('episodesList', { projectId: fish });
  expect(after.map((e) => e.fishing.storyId)).toEqual(['fish-relay', 'fish-family']);
  expect(after[1].voiceAudioIds).toEqual(voiceIds);
  expect(after[0].fishing.recording).toBe('示例一.mp4');
  expect(after.flatMap((e) => e.shots).some((s) => !!s.jobId)).toBe(false);
  await checkHidden();
  expect(errors).toEqual([]);
  console.log('PASS studio', version, { packaged, hidden: true, profiles: 'isolated', errors });
} finally {
  if (errors.length) console.error(errors);
  await app.close();
}
