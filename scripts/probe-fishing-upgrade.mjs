// Run against a prior worker binary, never a prior database or real user profile.
import { strict as assert } from 'node:assert';
import { mkdtempSync } from 'node:fs';
import path from 'node:path';
import { Ledger } from '../services/workflow/src/db/client.ts';
import { buildRoot, cacheRoot } from './paths.mjs';
const oldWorker = process.env.LUMI_PREV_DB_WORKER;
if (!oldWorker || !path.isAbsolute(oldWorker) || path.basename(oldWorker) !== 'db-worker.cjs') throw Error('OLD_WORKER_PATH_REQUIRED');
const newWorker = path.join(buildRoot, 'db-worker.cjs');
const file = path.join(mkdtempSync(path.join(cacheRoot, 'profiles/upgrade-fish-')), 'synthetic.sqlite');
const legacy = ['m0-synthetic-project', 'fanying', 'fanying-qiyi'];
const fish = 'fishing-hunter';
const run = async (worker, check) => {
  const db = new Ledger(worker, file, 'mock-approval-test');
  try {
    await db.ready;
    await db.call('workspace.bootstrap');
    return await check(db);
  } finally {
    await db.close();
  }
};
async function snapshot(db) {
  const state = [];
  for (const projectId of legacy) {
    const opts = { projectId };
    state.push({
      workflow: await db.call('custom.getWorkflow', opts),
      materials: await db.call('custom.listMaterialOverrides', opts),
      episodes: await db.call('episodes.list', opts),
      voices: await db.call('episodes.listVoices', opts),
      assets: await db.call('episodes.listAssetMeta', opts),
    });
  }
  return state;
}
const initial = await run(oldWorker, async (db) => {
  assert.equal(
    (await db.call('workspace.summary')).projects.some((p) => p.id === fish),
    false,
  );
  for (const projectId of legacy) {
    const { graph } = await db.call('custom.getWorkflow', { projectId });
    graph.nodes[0].instruction = '保留已有工作流 ' + projectId;
    await db.call('custom.saveWorkflow', { projectId, graph, now: 10001 });
    await db.call('custom.saveMaterialOverride', {
      projectId,
      materialId: 'rule-video-prompt',
      text: '保留已有写法 ' + projectId,
      now: 10002,
    });
    await db.call('episodes.upsert', {
      projectId,
      title: '保留剧集 ' + projectId,
      scriptText: '旧读本',
      summary: '原有梗概',
      seriesMode: 'serial',
      assetIds: ['demo-asset'],
    });
  }
  return snapshot(db);
});
await run(newWorker, async (db) => {
  assert.deepEqual(await snapshot(db), initial);
  assert.equal((await db.call('workspace.summary')).projects.filter((p) => p.id === fish).length, 1);
  const { graph } = await db.call('custom.getWorkflow', { projectId: fish });
  assert.equal(graph.nodes.length, 10);
  await db.call('custom.saveMaterialOverride', { projectId: fish, materialId: 'rule-video-prompt', text: '测试钓鱼', now: 10003 });
  await db.call('episodes.upsert', { projectId: fish, title: '钓鱼草稿', fishing: { storyId: 'fish-turn' } });
  assert.deepEqual(await snapshot(db), initial);
});
await run(oldWorker, async (db) => {
  assert.deepEqual(await snapshot(db), initial);
});
await run(newWorker, async (db) => {
  assert.deepEqual(await snapshot(db), initial);
  assert.equal((await db.call('episodes.list', { projectId: fish }))[0].fishing.storyId, 'fish-turn');
  assert.equal((await db.call('workspace.summary')).projects.filter((p) => p.id === fish).length, 1);
});
console.log(
  'PASS previous → current → previous → current on isolated data. All 3 legacy workflows, overrides and episode records unchanged.',
);
