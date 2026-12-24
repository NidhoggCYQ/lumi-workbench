import { expect } from '@playwright/test';
import { launchElectronTest } from '../tests/electron-test.ts';
import { mkdtempSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { buildRoot, cacheRoot, devEnv, evidenceRoot, root } from './paths.mjs';

const profile = mkdtempSync(path.join(cacheRoot, 'profiles/remix-'));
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
      path: path.join(process.env.LUMI_SHOTS ?? evidenceRoot, (packaged ? 'installed-' : 'dev-') + name + '.png'),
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

  await checkHidden();
  expect((await rpc('paths', {})).profile).toBe(profile);
  expect(await rpc('episodesList', { projectId: fish })).toHaveLength(0);

  await expect(p.locator('.fr-blank')).toBeVisible();
  await expect(p.locator('.rx-poster:visible')).toHaveCount(0);
  const fixture = process.env.LUMI_DRAFT_FIXTURE ? JSON.parse(readFileSync(process.env.LUMI_DRAFT_FIXTURE, 'utf8')) : {
    title: '测试读本', scriptText: '两条鱼正在水下商量。', shots: [{ id:'sample', shotNo:1, title:'开场', durationSeconds:3, prompt:'水下' }],
  };
  const { title, seriesMode, modelId, openingLine, summary, fishing, shots, subtitles, scriptText } = fixture;
  await rpc('episodeUpsert', {
    projectId: fish, episodeNo: 1, title, seriesMode, modelId, openingLine, summary, fishing, shots, subtitles, scriptText,
  });
  const before = await rpc('episodesList', {projectId:fish});
  await button('刷新记录').click();
  await expect(p.locator('.fr-page h1')).toHaveText(title);
  await expect(p.locator('.fr-page')).toContainText(scriptText.split('【读本】').at(-1).trim().slice(0,7));
  await expect(p.locator('.fr-desk textarea,.fr-desk input')).toHaveCount(0);
  const dark = async (mode) => {
    if ((await p.locator('html').evaluate(el => el.classList.contains('dark'))) !== mode) await button('切换明暗主题').click();
    await expect.poll(() => p.locator('html').evaluate(el => el.classList.contains('dark'))).toBe(mode);
  };
  await dark(true);
  await width(1440,850);
  await image('01-剧情');
  await button('分镜 ' + shots.length).click();
  await expect(p.locator('.fr-shot')).toHaveCount(shots.length);
  await image('02-分镜');
  await button('制作进度').click();
  await expect(p.locator('.fr-shot').first()).toContainText('未提交');
  await image('03-记录');
  await width(990,760);
  await button('完整剧情').click();
  await image('04-窄屏');
  await dark(false);
  await width(1440,850);
  await image('05-浅色');
  await dark(true);
  await button('剧情与资料').click();
  const cards = p.locator('.fk-library .library-section > .material-grid > .story');
  await expect(cards).toHaveCount(6);
  await expect(cards.first()).toContainText('追钓断竿王');
  await expect(cards.nth(2)).toContainText('歌曲改编');
  await expect(p.locator('.fr-archive .story')).toHaveCount(7);
  await button('剧情配置').click();
  await expect(cards).toHaveCount(6);
  await expect(p.locator('.fk-library .rules')).toHaveCount(0);
  await width(990, 840);
  await image('配置窄屏');
  await dark(false);
  await image('配置浅色');
  await width(1550, 970);
  await dark(true);
  await button('全部资料').click();
  await expect(p.locator('.fk-library .rules')).toHaveCount(9);
  await expect(p.locator('.fk-library')).toContainText('还没有角色参考');
  await expect(p.locator('.fk-edition .fk-print')).toHaveCount(6);
  await expect.poll(() => p.evaluate(async () => {
    const img = new Image();
    img.src = 'branding/fishing-library.png';
    await img.decode();
    return img.naturalWidth;
  })).toBeGreaterThan(1000);
  await image('06-配置');
  const counts = [0,1,1,3,1,2];
  for (let i=0;i<counts.length;i++) {
    const offset = () => p.locator('.workspace').evaluate((e) => e.scrollTop);
    await cards.nth(i).scrollIntoViewIfNeeded();
    const originalOffset = await offset();
    await cards.nth(i).click();
    await expect(p.getByRole('dialog', { name: '剧情配置详情' })).toBeVisible();
    await expect(cards).toHaveCount(6);
    await expect(p.locator('.fr-references figure')).toHaveCount(counts[i]);
    await expect(p.locator('.rx-document')).toContainText('专属提示词框架');
    await expect(p.locator('.rx-document')).toContainText('验收重点');
    if (i === 0) {
      const doc = p.locator('.rx-document');
      await expect(doc).toContainText('鱼竿可以断，巨物必须上');
      await expect(doc).toContainText('就给我一根牙签');
      await expect(doc).toContainText('身份反转');
      await expect(doc.locator('details').first()).toContainText('9 镜');
      await image('断竿王');
      const contents = p.getByRole('navigation', { name: '配置目录' });
      await contents.getByText('结构拆解', { exact: false }).click();
      await contents.getByText('示例分镜', { exact: false }).click();
      await expect(doc.locator('.fk-speech').last()).toBeVisible();
      await image('示例分镜');
    }
    if (i === 1) {
      const doc = p.locator('.rx-document');
      await expect(doc).toContainText('画风参考 · 《疯狂水世界》');
      await expect(doc).toContainText('谁把我家钓走了？');
      await expect(doc).toContainText('第三竿超出预期');
      await expect(doc).not.toContainText('最后一棒下水');
      if (process.env.LUMI_CHECK_LAUNCH_REFS === '1') {
        const images = doc.locator('.fr-launch-stills img');
        await expect(images).toHaveCount(3);
        await expect.poll(() => images.evaluateAll(nodes => nodes.every(img => img.naturalHeight > img.naturalWidth && img.naturalWidth > 0))).toBe(true);
      }
    }
    if(i===2) await expect(p.locator('.rx-document')).toContainText('主轨');
    await expect(p.locator('dialog:visible')).toHaveCount(1);
    await image('结构-'+(i+1));
    if (i === 1) await p.keyboard.press('Escape');
    else await button('关闭剧情卡片').click();
    await expect(p.locator('dialog:visible')).toHaveCount(0);
    expect(await offset()).toBe(originalOffset);
  }
  await button('工作流').click();
  await expect(p.locator('.fish-step')).toHaveCount(10);
  await expect(p.locator('.workflow-page')).toContainText('对话确定今天拍什么');
  await image('07-工作流');
  const current = await rpc('episodesList', {projectId:fish});
  expect(current).toEqual(before);
  expect(current[0].shots.every(s=>!s.quoteId && !s.jobId)).toBe(true);
  await button('分集制作').click();
  await rpc('episodeUpsert', {projectId:fish, episodeNo:2, title:'对话新增第二集', scriptText:'没有提交的视频', fishing:{ storyId:'fish-school' }});
  await p.evaluate(() => window.dispatchEvent(new Event('focus')));
  await expect(p.locator('.fr-index button')).toHaveCount(2);
  await expect(p.locator('.fr-page h1')).toContainText('对话新增第二集');
  await p.locator('.fr-index button').last().click();
  await expect(p.locator('.fr-page h1')).toHaveText(title);
  await checkHidden();
  expect(errors).toEqual([]);
  console.log('PASS reader',version,{packaged,hidden:true,isolated:true,profiles:6,references:8,unchanged:true,quotes:0,jobs:0});
} finally {
  if(errors.length)console.error(errors);
  await app.close();
}
