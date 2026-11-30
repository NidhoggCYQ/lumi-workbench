// Runs against the complete, pinned BeatDesign work copy, never production data.
import assert from 'node:assert/strict';
import { readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { createHash } from 'node:crypto';
import { createProject, loadProjectWithLatestSnapshot } from '@/core/projects/projects';
import { importLocalProjectAsset } from '@/core/projects/import-local-asset';
import { getProjectAssetById } from '@/core/workspace-lib/assets/user-assets';
import { resolveLocalProjectAssetPath } from '@/core/projects/local-project-assets';
import { persistBeatDesignCommand } from '@/core/commands/persist';
import { loadProjectTimeline } from '@/core/editor/timeline-state';
import { closeSqliteDb } from '@/core/db/sqlite';
import { getDb } from '@/core/workspace-lib/db-adapter';
import { userAsset } from '@/config/db/schema';
import { eq } from 'drizzle-orm';
import { getActiveGenerationProvider } from '@/core/generation-providers/registry';
import { getRegisteredEffectById } from '@/core/effects/registered-effects';

const data = process.env.BEATDESIGN_DATA_DIR;
if (!data || !process.env.LUMI_PROBE_MARKER) throw new Error('ISOLATED_PROBE_REQUIRED');
const marker = resolve(data, 'probe.json');
const phase = process.argv.at(-1);
const hash = (b: Uint8Array) => createHash('sha256').update(b).digest('hex');
const provider = getActiveGenerationProvider();
assert.equal(provider.id, 'lumi-workflow');
await assert.rejects(provider.assertConfigured!, /LUMI_WORKFLOW_REQUIRED/);
await assert.rejects(() => provider.createAdapter(getRegisteredEffectById(6)!).createGeneration({}), /LUMI_WORKFLOW_REQUIRED/);
try {
  if (phase === 'write') {
    const project = await createProject({ name: 'Lumi M0 synthetic canvas' });
    const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aMjkAAAAASUVORK5CYII=', 'base64');
    const fixture = resolve(data, 'synthetic.png');
    await writeFile(fixture, png);
    const asset = await importLocalProjectAsset({ projectId: project.id, filePath: fixture });
    const command: any = {
      type: 'canvas.apply',
      operations: [
        {
          type: 'upsert_card',
          card: {
            id: 'lumi-card',
            assetId: asset.id,
            kind: 'asset',
            type: 'image',
            name: 'Synthetic pixel',
            url: asset.publicUrl,
            prompt: '',
            referenceCardIds: [],
            workflowTemplateId: null,
            status: 'succeeded',
            error: null,
            modelId: '',
            aspectRatio: '1:1',
            outputQuality: '',
            duration: '5s',
            mode: 'quality',
            variant: 'standard',
            quality: 'standard',
            sourceGenerationId: null,
          },
          frame: { x: 40, y: 50, w: 240, h: 240 },
        },
      ],
    };
    const request: any = {
      projectId: project.id,
      origin: 'mcp',
      commandId: 'lumi-create-card',
      idempotencyKey: 'lumi-create-card',
      expectedRevision: 1,
      command,
    };
    const first = await persistBeatDesignCommand(request);
    assert.equal(first.ok, true, JSON.stringify(first));
    const duplicate = await persistBeatDesignCommand(request);
    assert.deepEqual(duplicate, first);
    const stale: any = await persistBeatDesignCommand({
      ...request,
      commandId: 'stale',
      idempotencyKey: 'stale',
      command: { type: 'canvas.apply', operations: [{ type: 'move_card', cardId: 'lumi-card', frame: { x: 100, y: 50, w: 240, h: 240 } }] },
    });
    assert.equal(stale.ok, false);
    assert.equal(stale.code, 'REVISION_CONFLICT');
    const timeline: any = await persistBeatDesignCommand({
      projectId: project.id,
      origin: 'mcp',
      commandId: 'lumi-add-clip',
      idempotencyKey: 'lumi-add-clip',
      command: {
        type: 'editor.apply',
        operations: [
          {
            type: 'add_clip',
            assetId: asset.id,
            sourceUrl: asset.publicUrl,
            name: 'Synthetic still',
            sourceType: 'image',
            sourceDuration: 3,
            clipId: 'lumi-clip',
          },
        ],
      },
    });
    assert.equal(timeline.ok, true, JSON.stringify(timeline));
    await writeFile(marker, JSON.stringify({ projectId: project.id, assetId: asset.id, sha256: hash(png), request, first }, null, 2));
    console.log(
      JSON.stringify({
        phase: 'write',
        passed: true,
        projectId: project.id,
        assetId: asset.id,
        checks: [
          'local asset import',
          'canvas card persisted',
          'duplicate receipt reused',
          'stale revision rejected',
          'timeline clip persisted',
          'unapproved provider rejected',
        ],
      }),
    );
  } else if (phase === 'read') {
    const saved = JSON.parse(await readFile(marker, 'utf8'));
    const state = await loadProjectWithLatestSnapshot({ projectId: saved.projectId });
    assert.equal(state?.snapshot.cards.length, 1);
    assert.equal(state?.snapshot.cards[0]?.assetId, saved.assetId);
    assert.equal(state?.snapshot.frames['lumi-card']?.x, 40);
    const asset = await getProjectAssetById({ projectId: saved.projectId, assetId: saved.assetId });
    assert.ok(asset);
    const rows = await (await getDb()).select({ sha256: userAsset.sha256 }).from(userAsset).where(eq(userAsset.id, saved.assetId));
    assert.equal(rows[0]?.sha256, saved.sha256);
    assert.equal(hash(await readFile(resolveLocalProjectAssetPath({ objectKey: asset.objectKey }))), saved.sha256);
    const receipt = await persistBeatDesignCommand(saved.request);
    assert.deepEqual(receipt, saved.first);
    const timeline = await loadProjectTimeline(saved.projectId);
    const clips = timeline?.document.tracks.flatMap((t) => t.clips) ?? [];
    assert.equal(clips.length, 1);
    assert.equal(clips[0]?.id, 'lumi-clip');
    assert.equal((globalThis as any).__lumiProbeDeniedEgress, 0);
    console.log(
      JSON.stringify({
        phase: 'cold-restart',
        passed: true,
        projectId: saved.projectId,
        checks: ['same asset bytes and SHA', 'same canvas id', 'same timeline clip', 'durable command receipt', 'no network attempted'],
      }),
    );
  } else throw new Error('INVALID_PROBE_PHASE');
} finally {
  await closeSqliteDb();
}
