import { expect, test } from 'vitest';
import { randomUUID } from 'node:crypto';
import { mkdtempSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { tmpdir } from 'node:os';
import { Ledger } from '../../services/workflow/src/db/client.js';
import { materialLibrary } from '../../services/workflow/src/materials.js';
import { productionService } from '../../services/workflow/src/production/service.js';
import { episodeService } from '../../services/workflow/src/production/episodes.js';
import { externalTools } from '../../services/workflow/src/mcp/external-tools.js';
import {
  FISHING_PROJECT_ID as projectId,
  GUGA_PROJECT_ID,
  FANYING_PROJECT_ID,
  FANYING_QIYI_PROJECT_ID,
  projectRoles,
  projectVoices,
  fishingStories,
} from '../../packages/contracts/src/project-library.js';
import { WorkflowGraph, defaultWorkflowGraph } from '../../packages/contracts/src/workflow-graph.js';
import { fishingWorkflow } from '../../packages/contracts/src/fishing-workflow.js';
import { fishingExample } from '../../packages/contracts/src/fishing-examples.js';
import { EpisodeUpsertInput } from '../../packages/contracts/src/episodes.js';

const root = process.cwd();
const worker = path.join(JSON.parse(readFileSync(path.join(root, '.local/dev-paths.json'), 'utf8')).cacheRoot, 'build/db-worker.cjs');
const original = [GUGA_PROJECT_ID, FANYING_PROJECT_ID, FANYING_QIYI_PROJECT_ID];

async function sandbox() {
  const home = mkdtempSync(path.join(tmpdir(), 'lumi-fish-'));
  const ledger = new Ledger(worker, path.join(home, 'test.sqlite'), 'offline-test');
  await ledger.ready;
  await ledger.call('workspace.bootstrap');
  const library = materialLibrary(root);
  const prod = productionService({
    ledger,
    source: root,
    home,
    desktopDir: home,
    storyTitle: (id, pid) => library.get(id, pid).title,
    videoKey: () => 'fake-test-key',
    adapter: () => {
      throw new Error('REAL_VIDEO_DISABLED');
    },
    fetchImpl: async () => {
      throw new Error('NETWORK_DISABLED');
    },
  });
  await prod.saveSettings({ wan: { baseUrl: 'http://127.0.0.1:18080/api/v1' }, pollIntervalMs: 0 });
  const ep = episodeService({ ledger, source: root, home, desktopDir: home, production: prod });
  const mcp = externalTools({ ledger, library, production: () => prod, episodes: () => ep });
  const sessionKey = randomUUID();
  const call = (tool: string, args: Record<string, unknown> = {}) =>
    mcp({ sessionKey, client: 'codex', tool, args: { project: projectId, ...args } }) as Promise<any>;
  return { ledger, home, prod, ep, call };
}
const shot = { id: 'shot-a', title: '水面滑行', shotNo: 1, durationSeconds: 10, aspectRatio: '9:16', prompt: '只拍滑动的凳子。' };
test('fish templates are verified and old catalogues and reference libraries stay isolated', () => {
  const lib = materialLibrary(root);
  const items = lib.list(projectId);
  expect(items).toHaveLength(13);
  expect(items.filter((i) => i.kind === 'story').map((i) => i.id)).toEqual(fishingStories.map((s) => s.id));
  expect(projectRoles(projectId)).toEqual([]);
  expect(projectVoices(projectId)).toEqual([]);
  const graph = WorkflowGraph.parse(fishingWorkflow());
  expect(graph.nodes).toHaveLength(10);
  for (const node of graph.nodes) for (const id of node.materialIds) expect(lib.get(id, projectId).text.length).toBeGreaterThan(200);
  for (const pid of original) {
    expect(lib.list(pid).some((i) => i.id.startsWith('fish-'))).toBe(false);
    expect(() => lib.get('fish-family', pid)).toThrow('MATERIAL_NOT_FOUND');
  }
  expect(() => lib.get('guga', projectId)).toThrow('MATERIAL_NOT_FOUND');
  const before = original.map((pid) => lib.get('rule-production', pid).sha256);
  lib.setOverride(projectId, 'rule-production', '钓鱼独有覆写');
  expect(original.map((pid) => lib.get('rule-production', pid).sha256)).toEqual(before);
});
test('every editable sample can prefill the same three shared shots and an optional story ending', () => {
  const lib = materialLibrary(root);
  for (const template of fishingStories) {
    const source = lib.get(template.id, projectId).text;
    const story = fishingExample(source, 'story');
    const game = fishingExample(source, 'gameplay');
    expect(story.invalid).toBe(false);
    expect(story.shots).toHaveLength(4);
    expect(game.shots).toEqual(story.shots.slice(0, 3));
    expect(story.transition).toBe('');
    expect(game.transition.length).toBeGreaterThan(10);
    expect(game.script).not.toContain(game.transition);
    expect(EpisodeUpsertInput.parse({ projectId, title: story.sample, shots: game.shots, scriptText: game.script }).shots).toHaveLength(3);
    const broken = fishingExample(source.replace('共用｜4', '共用｜90'), 'story');
    expect(broken.invalid).toBe(true);
    expect(broken.shots).toEqual([]);
  }
  lib.setOverride(projectId, 'fish-lab', '- 共用｜6｜测试镜头｜现场改写\n- 实机衔接｜录屏手工剪接');
  expect(fishingExample(lib.get('fish-lab', projectId).text, 'gameplay').shots[0]?.prompt).toBe('现场改写');
});

test('workflow graph and external guide follow the active project through save and reset', async () => {
  const { ledger, call } = await sandbox();
  try {
    const guide = await call('lumi_guide');
    expect(guide.workflowSteps).toContain('批量选题与去重');
    expect(guide.guide).toContain('fishing-hunter');
    expect(guide.guide).not.toContain('咕嘎');
    const edited = fishingWorkflow();
    edited.nodes[0]!.instruction = '钓鱼试用改动';
    await ledger.call('custom.saveWorkflow', { projectId, graph: edited, now: Date.now() });
    expect((await call('lumi_guide')).workflowSteps).toContain('钓鱼试用改动');
    for (const pid of original) {
      expect((await ledger.call('custom.getWorkflow', { projectId: pid })).graph).toEqual(defaultWorkflowGraph());
    }
    await ledger.call('custom.resetWorkflow', { projectId });
    expect((await ledger.call('custom.getWorkflow', { projectId })).graph).toEqual(fishingWorkflow());
  } finally {
    await ledger.close();
  }
});
test('new series episodes can link to a previous standalone without taking any job, quote or recording into shots', async () => {
  const { ledger, ep, call, home, prod } = await sandbox();
  try {
    const parent = await call('lumi_episode_upsert', { title: '叫家长', fishing: { storyId: 'fish-relay', next: '一枚亮片' } });
    const data = {
      title: '战利品',
      seriesMode: 'serial',
      linkedPrevEpisodeId: parent.id,
      fishing: { storyId: 'fish-family', previous: '一枚亮片', ending: 'gameplay', recording: '试用素材.mp4', timeRange: '3–9 秒' },
      shots: [shot, { ...shot, id: 'shot-b', title: '鱼线绷紧', shotNo: 2 }, { ...shot, id: 'shot-c', title: '掉头', shotNo: 3 }],
    };
    const child = await call('lumi_episode_upsert', data);
    const view = await ep.getEpisode(projectId, child.id);
    expect(view.linkedPrevEpisodeId).toBe(parent.id);
    expect(view.fishing).toMatchObject(data.fishing);
    expect(view.shots.every((s) => s.quoteId == null && s.jobId == null)).toBe(true);
    expect((await ep.getEpisode(projectId, parent.id)).shots).toEqual([]);
    const foreign = await ep.upsertEpisode({ projectId: GUGA_PROJECT_ID, title: '测试用独立集' });
    await expect(ep.upsertEpisode({ projectId, ...data, linkedPrevEpisodeId: foreign.id })).rejects.toThrow();
    await expect(ep.upsertEpisode({ projectId, id: parent.id, title: '循环', linkedPrevEpisodeId: child.id })).rejects.toThrow();
    expect(await prod.projectVideoRoot(projectId)).toBe(path.join(home, '钓鱼', '巨物猎手-视频'));
    const own = path.join(home, 'custom');
    await prod.saveSettings({ videoRoot: own });
    expect(await prod.projectVideoRoot(projectId)).toBe(path.join(own, '巨物猎手'));
    expect(await prod.projectVideoRoot(GUGA_PROJECT_ID)).toBe(own);
    const quote = await call('lumi_episode_quote', { episodeIds: [child.id], modelId: 'happywan' });
    expect(quote.boundShots).toHaveLength(3);
    expect(JSON.stringify(quote)).not.toContain('试用素材.mp4');
    const q = await ledger.call('video.getQuote', { quoteId: quote.quote.quoteId });
    expect(q.items.every((item: any) => item.storyId === 'fish-family' && item.category === '鱼家日常')).toBe(true);
    await ep.deleteEpisode(projectId, parent.id);
    expect((await ep.getEpisode(projectId, child.id)).linkedPrevEpisodeId).toBeNull();
    expect(await ledger.call('video.listJobs', { projectId })).toHaveLength(0);
  } finally {
    await ledger.close();
  }
});
test('partial external edits keep shots and sound order, while an explicit clear or new model invalidates a quote', async () => {
  const { ledger, ep, call } = await sandbox();
  try {
    const ids = ['audio-' + 'a'.repeat(64), 'audio-' + 'b'.repeat(64)];
    const created = await call('lumi_episode_upsert', {
      title: '回来的浮漂',
      scriptText: '第一段',
      seriesMode: 'serial',
      openingLine: '岸上没人。',
      fishing: { storyId: 'fish-family', code: 'DY-103', ending: 'gameplay', next: '蓝漂' },
      voiceAudioIds: ids,
      shots: [{ ...shot, useEpisodeVoice: false }],
    });
    const quoted = await ep.quoteEpisodes({ projectId, episodeIds: [created.id], modelId: 'happywan' });
    const updated = await call('lumi_episode_upsert', { id: created.id, title: '回来的浮漂', fishing: { review: '只改这个' } });
    expect(updated).toMatchObject({
      scriptText: '第一段',
      seriesMode: 'serial',
      openingLine: '岸上没人。',
      voiceAudioIds: ids,
      fishing: { storyId: 'fish-family', code: 'DY-103', ending: 'gameplay', next: '蓝漂', review: '只改这个' },
    });
    expect(updated.shots[0].quoteId).toBe(quoted.quote.quoteId);
    await expect(
      ledger.call('episodes.bindShotQuotes', {
        projectId,
        revisions: { [created.id]: created.updatedAt },
        bindings: [{ episodeId: created.id, shotId: shot.id, quoteId: 'old', quoteItemNo: 1 }],
      }),
    ).rejects.toThrow('报价过程中');
    const different = await call('lumi_episode_upsert', { id: created.id, title: created.title, modelId: 'wan-3.0', voiceAudioIds: [] });
    expect(different.shots[0].quoteId).toBeNull();
    expect(different.voiceAudioIds).toEqual([]);
    const empty = await call('lumi_episode_upsert', { id: created.id, title: created.title, shots: [] });
    expect(empty.shots).toEqual([]);
    expect(await ledger.call('video.listJobs', { projectId })).toHaveLength(0);
  } finally {
    await ledger.close();
  }
});

test('empty, mixed-model, mismatched voices and stale quotes do not dispatch jobs', async () => {
  const { ledger, ep } = await sandbox();
  try {
    const a = await ep.upsertEpisode({ projectId, title: '旧桥', shots: [shot] });
    const b = await ep.upsertEpisode({
      projectId,
      title: '新桥',
      shots: [shot],
      modelId: 'wan-3.0',
      voiceAudioIds: ['audio-' + '3'.repeat(64)],
    });
    expect(() => EpisodeUpsertInput.parse({ projectId, title: '串项目', fishing: { storyId: 'qiyi-adventure' } })).toThrow();
    await expect(ep.quoteEpisodes({ projectId, episodeIds: [] })).rejects.toThrow();
    await expect(ep.quoteEpisodes({ projectId, episodeIds: [a.id, b.id], modelId: 'happywan' })).rejects.toThrow('分别报价');
    await expect(ep.quoteEpisodes({ projectId, episodeIds: [b.id], modelId: 'wan-3.0' })).rejects.toThrow('参考配音');
    const q = await ep.quoteEpisodes({ projectId, episodeIds: [a.id], modelId: 'happywan' });
    const changed = await ep.upsertEpisode({ projectId, id: a.id, title: a.title, shots: [{ ...shot, prompt: '更新后' }] });
    expect(changed.shots[0]!.quoteId).toBeNull();
    await expect(
      ep.confirmEpisodeQuote({
        projectId,
        quoteId: q.quote.quoteId,
        chatId: q.chatId,
        userConfirmation: '费用 ' + q.quote.total + ' 我确认，开始生成',
      }),
    ).rejects.toThrow('重新核对');
    expect(await ledger.call('video.listJobs', { projectId })).toHaveLength(0);
  } finally {
    await ledger.close();
  }
});
