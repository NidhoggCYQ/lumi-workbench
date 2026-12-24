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
  if (process.env.LUMI_DRAFT_FIXTURE) {
    const previous = JSON.parse(readFileSync(process.env.LUMI_DRAFT_FIXTURE, 'utf8'));
    const { title, seriesMode, modelId, openingLine, summary, fishing, shots, subtitles, scriptText } = previous;
    await rpc('episodeUpsert', {
      projectId: fish,
      episodeNo: 1,
      title,
      seriesMode,
      modelId,
      openingLine,
      summary,
      fishing,
      shots,
      subtitles,
      scriptText,
    });
    await button('工作流').click();
    await button('分集制作').click();
    await expect(p.locator('.ep-card')).toHaveCount(1);
    await expect(p.locator('.ep-card')).toContainText('分镜草稿');
  }
  const before = await rpc('episodesList', { projectId: fish });
  const dark = async (mode) => {
    if ((await p.locator('html').evaluate((el) => el.classList.contains('dark'))) !== mode) await button('切换明暗主题').click();
    await expect.poll(() => p.locator('html').evaluate((el) => el.classList.contains('dark'))).toBe(mode);
  };
  const editor = p.locator('dialog.rx-editor');
  const noOverflow = async (selector) => {
    const over = await p
      .locator(selector)
      .evaluateAll((els) =>
        els
          .filter((el) => el.clientWidth && el.scrollWidth > el.clientWidth + 2)
          .map((el) => [el.className, el.scrollWidth, el.clientWidth]),
      );
    expect(over).toEqual([]);
  };
  const openLegacy = async () => {
    await p.getByText('分集管理与旧版工具', { exact: true }).click();
    await p.getByText('旧版手动起稿', { exact: true }).click();
  };
  await openLegacy();
  await dark(true);
  await width(1415, 770);
  await expect(p.locator('.rx-poster')).toHaveCount(2);
  if (process.env.LUMI_FISH_LOCAL) {
    await expect(p.locator('.rx-poster img')).toHaveCount(2);
    expect(await p.locator('.rx-poster img').evaluateAll((els) => els.every((el) => el.naturalWidth > 0))).toBe(true);
    await expect(p.locator('.rx-metrics')).toHaveCount(2);
  }
  await image('01-首页');
  await noOverflow('.episodes-content,.rx-poster-body,.rx-projects,.rx-slate');
  await width(780, 760);
  await image('02-窄屏');
  await noOverflow('.episodes-content,.rx-poster-body,.rx-projects,.rx-slate');
  await width(1280, 720);
  await dark(false);
  await image('03-浅色');
  await dark(true);
  await width(1415, 770);
  await button('荒诞脑洞反转').click();
  await expect(p.locator('.rx-poster')).toHaveCount(3);
  await image('18-荒诞反转');
  await button('看《湖底塞子》原片拆解').click();
  await expect(editor.locator('.rx-beats button')).toHaveCount(4);
  await image('19-放大日常');
  await button('关闭故事编辑器').click();
  await button('鱼拟人搞笑').click();
  await image('20-鱼拟人');
  await button('用《双鱼测试》写新故事').click();
  await expect(field('片名')).toHaveValue('我和它同时落水，你先救谁？');
  await expect(editor).toContainText('咱俩同时落水，他先救谁？');
  await button('自填新梗').click();
  await expect(editor.getByRole('textbox', { name: '两条鱼争什么', exact: true })).toHaveValue('他最舍不得谁？');
  await image('23-自填新梗');
  await editor.getByRole('textbox', { name: '两条鱼争什么', exact: true }).fill('他先给谁撑伞？');
  await editor.getByRole('textbox', { name: '怎么算赢', exact: true }).fill('往哪边挪伞，就选谁。');
  await editor.getByRole('textbox', { name: '怎么试他', exact: true }).fill('两条鱼跳上露台，左右各一条。');
  await editor.getByRole('textbox', { name: '意外答案', exact: true }).fill('他把伞罩在半桶鱼饵上。');
  await editor.getByRole('textbox', { name: '最后一句', exact: true }).fill('咱俩还不如一桶面。');
  await expect(field('片名')).toHaveValue('他先给谁撑伞？');
  await expect(editor.locator('.rx-timeline')).toContainText('半桶鱼饵');
  await expect(editor.locator('.rx-timeline')).not.toContainText('壁纸');
  await image('24-新梗改写');
  await button('谁被秒回').click();
  await expect(editor).toContainText('秒回');
  await button('谁先被救').click();
  await button('夸张漫画').click();
  await field('故事形式').selectOption('serial');
  await expect(editor).toContainText('夸张漫画');
  await image('21-双鱼选梗');
  await button('原片拆解').click();
  await editor.locator('.rx-beats button').last().click();
  await image('22-双鱼测偏爱');
  await button('关闭故事编辑器').click();
  await button('放弃修改').click();
  await button('AI 整活剧情').click();
  await button('看《启动》原片拆解').click();
  await expect(editor.locator('.rx-beats button')).toHaveCount(7);
  await editor.locator('.rx-beats button').last().click();
  await expect(editor.locator('.rx-hint')).toContainText('大小对照');
  await image('04-原片接力');
  await button('用这套写新故事').click();
  await expect(editor.locator('.rx-timeline article')).toHaveCount(8);
  await expect(editor).toContainText('31 秒');
  await image('05-接力分镜');
  await field('开场地点').fill('深海烧烤节');
  await expect(editor.locator('.rx-timeline')).toContainText('深海烧烤节');
  await button('修改第 1 镜').click();
  await field('台词 1').fill('钓得过我的，今晚都免单！');
  await field('秒数 1').fill('5');
  await image('06-改单镜');
  await button('完成修改').click();
  await button('连起来读').click();
  await expect(editor).toContainText('钓得过我的，今晚都免单！');
  await expect(editor).toContainText('32 秒');
  await image('07-连读');
  await button('新故事分镜').click();
  await button('水库拔河').click();
  await expect(editor).toContainText('三名壮汉');
  await editor.getByRole('button', { name: /夜市外卖/ }).click();
  await expect(editor).toContainText('深海烧烤节');
  await button('保存为分镜草稿').click();
  await expect(modal).toBeVisible();
  await image('08-已存剧本');
  await tab('分镜与视频').click();
  await expect(modal.locator('.ep-shot-card')).toHaveCount(8);
  await image('09-已存分镜');
  await button('关闭详情').click();
  await button('看《烂奇迹》原片拆解').click();
  await expect(editor.locator('.rx-beats button')).toHaveCount(6);
  await editor.locator('.rx-beats button').nth(3).click();
  await image('10-鱼群反转');
  await button('用这套写新故事').click();
  await expect(editor.locator('.rx-timeline article')).toHaveCount(7);
  await expect(editor).toContainText('无对白');
  await expect(editor).toContainText('25 秒');
  await image('11-合影分镜');
  await width(780, 760);
  await noOverflow('.rx-editor,.rx-split,.rx-options,.rx-board,.rx-timeline');
  await image('12-窄屏分镜');
  await width(1415, 770);
  await button('接游戏实机').click();
  await expect(editor.locator('.rx-timeline article')).toHaveCount(5);
  await expect(editor).toContainText('另剪');
  await expect(editor.locator('.rx-timeline')).not.toContainText('大爷还在比耶');
  await image('13-接实机');
  await button('保存为分镜草稿').click();
  await expect(modal).toBeVisible();
  await button('关闭详情').click();
  await expect(p.locator('.ep-card')).toHaveCount(before.length + 2);
  await image('14-分集列表');
  const created = await rpc('episodesList', { projectId: fish });
  expect(created.slice(0, before.length)).toEqual(before);
  const first = created[before.length];
  expect(first.fishing.storyId).toBe('fish-launch');
  expect(first.shots[0].durationSeconds).toBe(5);
  expect(first.shots[0].prompt).toContain('深海烧烤节');
  expect(first.subtitles[0]).toMatchObject({ text: '钓得过我的，今晚都免单！', startSec: 0, endSec: 5 });
  const second = created[before.length + 1];
  expect(second.fishing).toMatchObject({ storyId: 'fish-miracle', ending: 'gameplay', recording: '' });
  expect(second.shots).toHaveLength(5);
  expect(second.subtitles).toEqual([]);
  expect(second.scriptText).not.toContain('大爷还在比耶');
  expect(second.fishing.transition).toContain('真实');
  expect(created.flatMap((x) => x.shots).every((s) => !s.jobId && !s.quoteId)).toBe(true);
  await button('剧情与资料').click();
  await expect(p.locator('.fk-library .material-card.story')).toHaveCount(13);
  await image('15-剧情配置');
  await p.locator('.fk-library .story').filter({ hasText: '歌曲改编' }).click();
  await p.getByText('旧版示例维护', { exact: true }).click();
  await button('修改旧版示例').click();
  await expect(editor.locator('.rx-timeline article')).toHaveCount(7);
  await field('压轴巨物').fill('红尾巨鲶');
  await editor.locator('.rx-timeline').evaluate((el) => (el.scrollTop = el.scrollHeight));
  await image('16-修改模板');
  await button('保存模板').click();
  await expect(editor).toHaveCount(0);
  await expect(p.locator('.library-reader')).toContainText('模板已保存');
  await button('关闭剧情卡片').click();
  await button('分集制作').click();
  await openLegacy();
  await button('用《烂奇迹》写新故事').click();
  await expect(field('压轴巨物')).toHaveValue('红尾巨鲶');
  await expect(editor).toContainText('红尾巨鲶');
  await field('片名').fill('不保存本次改动');
  await button('关闭故事编辑器').click();
  await button('放弃修改').click();
  expect(await rpc('episodesList', { projectId: fish })).toEqual(created);
  await button('鱼拟人搞笑').click();
  await button('用《双鱼测试》写新故事').click();
  await button('夸张漫画').click();
  await field('故事形式').selectOption('serial');
  await field('画幅').selectOption('16:9');
  await button('保存为分镜草稿').click();
  await expect(modal).toBeVisible();
  await button('关闭详情').click();
  const last = (await rpc('episodesList', { projectId: fish })).at(-1);
  expect(last.fishing.storyId).toBe('fish-test');
  expect(last.seriesMode).toBe('serial');
  expect(last.shots.every((s) => s.aspectRatio === '16:9' && s.prompt.includes('二维彩漫') && !s.quoteId && !s.jobId)).toBe(true);
  await button('AI 整活剧情').click();
  await button('追钓断竿王').click();
  await expect(editor).toBeVisible();
  await expect(editor).toContainText('换回来行吗');
  await expect(editor).not.toContainText('原片拆解');
  await expect(field('故事形式')).toHaveValue('serial');
  await button('保存为分镜草稿').click();
  await expect(modal).toBeVisible();
  await button('关闭详情').click();
  const king = (await rpc('episodesList', { projectId: fish })).at(-1);
  expect(king.fishing.storyId).toBe('fish-king');
  expect(king.seriesMode).toBe('serial');
  expect(king.shots).toHaveLength(9);
  expect(king.shots.every((s) => !s.quoteId && !s.jobId)).toBe(true);
  await button('工作流').click();
  await expect(p.locator('.fish-step')).toHaveCount(10);
  await image('17-工作流');
  for (const id of ['fanying', 'fanying-qiyi', 'm0-synthetic-project']) {
    await project.selectOption(id);
    await expect(p.locator('.angler-studio')).toHaveCount(0);
    await expect(p.locator('.workflow-page')).not.toContainText('鱼群反转');
  }
  await checkHidden();
  expect(errors).toEqual([]);
  console.log('PASS remix', version, { packaged, hidden: true, isolated: true, changesToPriorDraft: 0, quotes: 0, submitted: 0 });
} finally {
  if (errors.length) console.error(errors);
  await app.close();
}
