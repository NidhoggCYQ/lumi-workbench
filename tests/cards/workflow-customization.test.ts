import { afterEach, expect, test } from 'vitest';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { randomBytes, randomUUID } from 'node:crypto';
import path from 'node:path';
import { Ledger } from '../../services/workflow/src/db/client.js';
import { materialLibrary, type MaterialOverrideRow } from '../../services/workflow/src/materials.js';
import { externalTools } from '../../services/workflow/src/mcp/external-tools.js';
import { productionService } from '../../services/workflow/src/production/service.js';
import { FANYING_PROJECT_ID } from '../../packages/contracts/src/project-library.js';
import { defaultWorkflowGraph, summarizeWorkflowForAi, type WorkflowGraph } from '../../packages/contracts/src/workflow-graph.js';

const root = process.cwd();
const worker = path.join(JSON.parse(readFileSync(path.join(root, '.local/dev-paths.json'), 'utf8')).cacheRoot, 'build/db-worker.cjs');
const tempDirs: string[] = [];

afterEach(() => {
  while (tempDirs.length) rmSync(tempDirs.pop()!, { recursive: true, force: true });
});

function openTempLedger() {
  const dir = mkdtempSync(path.join(path.dirname(worker), 'wf-custom-'));
  tempDirs.push(dir);
  const dbPath = path.join(dir, 'ledger.sqlite');
  const key = randomBytes(32).toString('hex');
  return { dir, dbPath, key, ledger: new Ledger(worker, dbPath, key) };
}

test('editable workflow graph persists per project and feeds MCP lumi_guide', async () => {
  const { dir, ledger } = openTempLedger();
  await ledger.ready;
  try {
    await ledger.call('workspace.bootstrap', { legacy: [] });
    const initial = await ledger.call<{ graph: WorkflowGraph; customized: boolean }>('custom.getWorkflow', {
      projectId: FANYING_PROJECT_ID,
    });
    expect(initial.customized).toBe(false);
    expect(initial.graph.nodes.length).toBe(defaultWorkflowGraph().nodes.length);
    expect(initial.graph.nodes.some((n) => n.id === 'step-ref-image')).toBe(true);
    expect(initial.graph.nodes.some((n) => n.id === 'step-cover')).toBe(true);

    const edited: WorkflowGraph = {
      ...initial.graph,
      nodes: [
        ...initial.graph.nodes.map((node) =>
          node.id === 'step-prompt' ? { ...node, instruction: '严格保持蕾娜 2D 粗黑描边画风与主观一镜到底。' } : node,
        ),
        {
          id: 'step-sample-check',
          title: '小批实片复盘',
          stage: '迭代优化',
          actor: 'user',
          summary: '看前两批成片后再调规则。',
          instruction: '核对 2D 画风与连续镜头表现，记录问题并回写规范。',
          x: 680,
          y: 580,
          enabled: true,
          materialIds: ['rule-video-prompt'],
          tools: [],
          targetPage: 'library',
          metricKey: '',
        },
      ],
      edges: [...initial.graph.edges, { id: 'e-sample', from: 'step-review', to: 'step-sample-check', label: '先看样片', kind: 'normal' }],
    };

    const saved = await ledger.call<{ graph: WorkflowGraph; customized: boolean }>('custom.saveWorkflow', {
      projectId: FANYING_PROJECT_ID,
      graph: edited,
      now: Date.now(),
    });
    expect(saved.customized).toBe(true);
    expect(saved.graph.nodes.some((n) => n.id === 'step-sample-check')).toBe(true);
    expect(summarizeWorkflowForAi(saved.graph)).toContain('严格保持蕾娜 2D 粗黑描边画风与主观一镜到底');

    const library = materialLibrary(root);
    const prod = productionService({
      ledger,
      source: root,
      home: dir,
      desktopDir: dir,
      storyTitle: (id, pid) => library.get(id, pid).title,
      videoKey: () => undefined,
    });
    const mcp = externalTools({ ledger, library, production: () => prod });
    const guide = (await mcp({
      sessionKey: randomUUID(),
      client: 'antigravity',
      tool: 'lumi_guide',
      args: { project: '凡应' },
    })) as { workflowCustomized: boolean; workflowSteps: string };
    expect(guide.workflowCustomized).toBe(true);
    expect(guide.workflowSteps).toContain('小批实片复盘');

    const reset = await ledger.call<{ customized: boolean; graph: WorkflowGraph }>('custom.resetWorkflow', {
      projectId: FANYING_PROJECT_ID,
    });
    expect(reset.customized).toBe(false);
    expect(reset.graph.nodes.some((n) => n.id === 'step-sample-check')).toBe(false);
  } finally {
    await ledger.close();
  }
});

test('manual material edits persist across restart, support revision rollback, and restore builtin default', async () => {
  const { dbPath, key, ledger } = openTempLedger();
  await ledger.ready;
  let second: Ledger | null = null;
  try {
    await ledger.call('workspace.bootstrap', { legacy: [] });
    const library = materialLibrary(root);
    const builtin = library.get('rule-video-prompt', FANYING_PROJECT_ID);
    expect(builtin.editable).toBe(true);
    expect(builtin.customized).toBe(false);

    const v1 = '# 凡应自定义规范 v1\n\n保持 2D 画风与一镜到底。';
    const v2 = '# 凡应自定义规范 v2\n\n补充蕾娜声口与自然晃动。';
    const saved1 = await ledger.call<{ updatedAt: number }>('custom.saveMaterialOverride', {
      projectId: FANYING_PROJECT_ID,
      materialId: 'rule-video-prompt',
      text: v1,
      previousText: builtin.text ?? '',
      note: '第一版手动调整',
      now: 1_700_000_000_000,
    });
    library.setOverride(FANYING_PROJECT_ID, 'rule-video-prompt', v1, saved1.updatedAt);
    expect(library.get('rule-video-prompt', FANYING_PROJECT_ID).customized).toBe(true);
    expect(library.get('rule-video-prompt', FANYING_PROJECT_ID).text).toBe(v1);

    const saved2 = await ledger.call<{ updatedAt: number }>('custom.saveMaterialOverride', {
      projectId: FANYING_PROJECT_ID,
      materialId: 'rule-video-prompt',
      text: v2,
      previousText: v1,
      note: '第二版细调',
      now: 1_700_000_010_000,
    });
    library.setOverride(FANYING_PROJECT_ID, 'rule-video-prompt', v2, saved2.updatedAt);
    const revisions = await ledger.call<{ id: number; note: string }[]>('custom.listMaterialRevisions', {
      projectId: FANYING_PROJECT_ID,
      materialId: 'rule-video-prompt',
    });
    expect(revisions.length).toBeGreaterThanOrEqual(3);
    const firstEditRev = revisions.find((r) => r.note === '第一版手动调整')!;
    const rolled = await ledger.call<{ text: string; updatedAt: number }>('custom.restoreMaterialRevision', {
      projectId: FANYING_PROJECT_ID,
      materialId: 'rule-video-prompt',
      revisionId: firstEditRev.id,
      now: 1_700_000_020_000,
    });
    expect(rolled.text).toBe(v1);

    await ledger.close();

    // Restart and hydrate overrides into a fresh library instance.
    second = new Ledger(worker, dbPath, key);
    await second.ready;
    const rows = await second.call<MaterialOverrideRow[]>('custom.listMaterialOverrides', {});
    const freshLib = materialLibrary(root);
    freshLib.hydrateOverrides(rows);
    expect(freshLib.get('rule-video-prompt', FANYING_PROJECT_ID).text).toBe(v1);
    expect(freshLib.get('rule-video-prompt', FANYING_PROJECT_ID).customized).toBe(true);

    // Role reference images support editable character requirements while keeping original image bytes & SHA-256 intact.
    const kaiDefault = freshLib.get('kai', FANYING_PROJECT_ID);
    const luohuaDefault = freshLib.get('luohua', FANYING_PROJECT_ID);
    expect(kaiDefault.editable).toBe(true);
    expect(kaiDefault.text).toContain('ki ki');
    expect(luohuaDefault.text).toContain('hua hua');
    const leinaRefBefore = freshLib.reference('leina', FANYING_PROJECT_ID);
    const customLeinaReq = '# 蕾娜 · 自定义角色要求\n\n- 声线保持 11 岁小女孩声线，仅说 reina。';
    const savedRole = await second.call<{ updatedAt: number }>('custom.saveMaterialOverride', {
      projectId: FANYING_PROJECT_ID,
      materialId: 'leina',
      text: customLeinaReq,
      previousText: freshLib.get('leina', FANYING_PROJECT_ID).text ?? '',
      note: '自定义蕾娜角色要求',
      now: 1_700_000_025_000,
    });
    freshLib.setOverride(FANYING_PROJECT_ID, 'leina', customLeinaReq, savedRole.updatedAt);
    expect(freshLib.get('leina', FANYING_PROJECT_ID).customized).toBe(true);
    expect(freshLib.get('leina', FANYING_PROJECT_ID).text).toBe(customLeinaReq);
    const leinaRefAfter = freshLib.reference('leina', FANYING_PROJECT_ID);
    expect(leinaRefAfter.sha256).toBe(leinaRefBefore.sha256);
    expect(leinaRefAfter.bytes.equals(leinaRefBefore.bytes)).toBe(true);

    // MCP lumi_guide & lumi_material_read expose the live customized role requirements.
    const prod = productionService({
      ledger: second,
      source: root,
      home: path.dirname(dbPath),
      desktopDir: path.dirname(dbPath),
      storyTitle: (id, pid) => freshLib.get(id, pid).title,
      videoKey: () => undefined,
    });
    const mcp = externalTools({ ledger: second, library: freshLib, production: () => prod });
    const guideAfter = (await mcp({
      sessionKey: randomUUID(),
      client: 'antigravity',
      tool: 'lumi_guide',
      args: { project: '凡应' },
    })) as { materials: { id: string; requirements?: string }[] };
    expect(guideAfter.materials.find((m) => m.id === 'leina')?.requirements).toBe(customLeinaReq);
    const roleRead = (await mcp({
      sessionKey: randomUUID(),
      client: 'antigravity',
      tool: 'lumi_material_read',
      args: { id: 'leina', project: '凡应' },
    })) as { requirements: string; text: string; customized: boolean };
    expect(roleRead.customized).toBe(true);
    expect(roleRead.requirements).toBe(customLeinaReq);
    expect(roleRead.text).toBe(customLeinaReq);

    // Reset role requirement back to builtin default.
    await second.call('custom.resetMaterialOverride', {
      projectId: FANYING_PROJECT_ID,
      materialId: 'leina',
      now: 1_700_000_028_000,
    });
    freshLib.setOverride(FANYING_PROJECT_ID, 'leina', null);
    expect(freshLib.get('leina', FANYING_PROJECT_ID).customized).toBe(false);
    expect(freshLib.get('leina', FANYING_PROJECT_ID).text).toContain('reina');

    // Reset restores exact builtin sha256.
    await second.call('custom.resetMaterialOverride', {
      projectId: FANYING_PROJECT_ID,
      materialId: 'rule-video-prompt',
      now: 1_700_000_030_000,
    });
    freshLib.setOverride(FANYING_PROJECT_ID, 'rule-video-prompt', null);
    const restored = freshLib.get('rule-video-prompt', FANYING_PROJECT_ID);
    expect(restored.customized).toBe(false);
    expect(restored.sha256).toBe(builtin.sha256);
  } finally {
    await second?.close();
  }
});
