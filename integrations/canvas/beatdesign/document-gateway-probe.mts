// Real BeatDesign/libSQL, owned synthetic profile, no GUI or network.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { createLumiDocumentGateway, type LumiMediaCommand } from '@/core/lumi/document-gateway';
import { closeSqliteDb } from '@/core/db/sqlite';

const home = process.env.BEATDESIGN_DATA_DIR;
if (!home || process.env.LUMI_PROBE_MARKER !== 'synthetic-only') throw new Error('OWNED_PROFILE_REQUIRED');
const marker = resolve(home, 'document-probe.json'),
  phase = process.argv.at(-1);
let clock = Date.now();
const gateway = createLumiDocumentGateway({ now: () => clock });
const projectId = 'synthetic-project',
  ui = { kind: 'ui', id: 'ui-session' } as const,
  agent = { kind: 'agent', id: 'agent-session' } as const;
const frame = { x: 20, y: 30, w: 240, h: 280 };
const rejects = (operation: Promise<unknown>, code: string) => assert.rejects(operation, (e: any) => e.code === code, code);
try {
  if (phase === 'write') {
    const created = await gateway.ensure(projectId, 'Synthetic lease test');
    assert.equal(created.created, true);
    assert.deepEqual(await gateway.ensure(projectId, 'Same project'), { ...created, created: false });
    const uiLease = await gateway.acquire(projectId, ui, 0);
    assert.equal(uiLease.epoch, 1);
    await rejects(gateway.acquire(projectId, agent, 1), 'EDIT_BUSY');
    const first: LumiMediaCommand = {
      documentId: created.documentId,
      operationId: randomUUID(),
      expectedRevision: 1,
      leaseEpoch: 1,
      operations: [{ type: 'createDraftNode', nodeId: 'draft-one', title: 'Not generated', prompt: 'Synthetic draft', frame }],
    };
    const firstReceipt: any = await gateway.apply(projectId, ui, first);
    assert.equal(firstReceipt.revision, 2);
    assert.deepEqual(await gateway.apply(projectId, ui, first), firstReceipt);
    await rejects(
      gateway.apply(projectId, ui, { ...first, operations: [{ ...first.operations[0], title: 'Different payload' }] }),
      'OPERATION_ID_CONFLICT',
    );
    await rejects(gateway.release(projectId, ui, 1, 1), 'REVISION_CONFLICT');
    await gateway.release(projectId, ui, 1, 2);
    const agentLease = await gateway.acquire(projectId, agent, 1);
    assert.equal(agentLease.epoch, 2);
    const move: LumiMediaCommand = {
      ...first,
      operationId: randomUUID(),
      expectedRevision: 2,
      leaseEpoch: 2,
      operations: [{ type: 'moveNode', nodeId: 'draft-one', frame: { ...frame, x: 160 } }],
    };
    await rejects(gateway.apply(projectId, ui, { ...move, leaseEpoch: 1 }), 'LEASE_LOST');
    const moved: any = await gateway.apply(projectId, agent, move);
    assert.equal(moved.revision, 3);
    const competing = [1, 2].map((n) => ({
      ...move,
      operationId: randomUUID(),
      expectedRevision: 3,
      operations: [{ type: 'renameNode' as const, nodeId: 'draft-one', title: 'Concurrent ' + n }],
    }));
    const race = await Promise.allSettled(competing.map((c) => gateway.apply(projectId, agent, c)));
    assert.equal(race.filter((r) => r.status === 'fulfilled').length, 1);
    assert.equal((race.find((r) => r.status === 'rejected') as PromiseRejectedResult).reason.code, 'REVISION_CONFLICT');
    const before = await gateway.inspect(projectId);
    const rollback = {
      ...move,
      operationId: randomUUID(),
      expectedRevision: before.revision,
      operations: [{ type: 'moveNode' as const, nodeId: 'draft-one', frame: { ...frame, x: 999 } }],
    };
    const failing = createLumiDocumentGateway({
      now: () => clock,
      afterSnapshotForTest: () => {
        throw new Error('SIMULATED_SAVE_ACK_FAILURE');
      },
    });
    await assert.rejects(failing.apply(projectId, agent, rollback), /SIMULATED_SAVE_ACK_FAILURE/);
    assert.deepEqual(await gateway.inspect(projectId), before);
    assert.equal(await gateway.receipt(projectId, rollback.operationId), null);
    const expireDuringSave = createLumiDocumentGateway({
      now: () => clock,
      afterSnapshotForTest: () => {
        clock += 31000;
      },
    });
    await rejects(expireDuringSave.apply(projectId, agent, { ...rollback, operationId: randomUUID() }), 'LEASE_EXPIRED');
    assert.equal((await gateway.inspect(projectId)).revision, before.revision);
    await rejects(gateway.apply(projectId, agent, rollback), 'LEASE_EXPIRED');
    const recovered = await gateway.acquire(projectId, ui, 2);
    assert.equal(recovered.epoch, 3);
    await rejects(gateway.apply(projectId, agent, rollback), 'LEASE_LOST');
    const other = await gateway.ensure('other-project', 'Other isolated document');
    await rejects(gateway.apply('other-project', ui, { ...rollback, leaseEpoch: 3 }), 'DOCUMENT_NOT_IN_PROJECT');
    assert.notEqual(other.documentId, created.documentId);
    // A valid operation identity survives lease changes and receipt-loss reconnect.
    assert.deepEqual(await gateway.apply(projectId, ui, { ...first, leaseEpoch: 3 }), firstReceipt);
    const current = await gateway.inspect(projectId);
    assert.equal(current.snapshot.cards.length, 1);
    assert.equal(current.snapshot.frames['draft-one'].x, 160);
    assert.equal(current.snapshot.cards[0].status, 'idle');
    assert.equal(current.snapshot.cards[0].url, null);
    await writeFile(
      marker,
      JSON.stringify({ projectId, first, firstReceipt, revision: current.revision, documentId: current.documentId, clock }),
    );
    console.log(
      JSON.stringify({
        phase,
        passed: true,
        checks: [
          'single document binding',
          'UI-agent release/handoff',
          'stale writer fence',
          'payload-bound idempotency',
          'concurrent revision conflict',
          'snapshot and receipt rollback',
          'lease expiry during commit rolls back',
          'cross-project scope',
          'no fake generated asset',
        ],
      }),
    );
  } else if (phase === 'crash') {
    const saved = JSON.parse(await readFile(marker, 'utf8'));
    clock = saved.clock + 3 * 86400000;
    const current = await gateway.inspect(projectId);
    const recovered = await gateway.acquire(projectId, ui, current.lease.epoch);
    const command: LumiMediaCommand = {
      documentId: current.documentId,
      operationId: randomUUID(),
      expectedRevision: current.revision,
      leaseEpoch: recovered.epoch,
      operations: [{ type: 'moveNode', nodeId: 'draft-one', frame: { ...frame, x: 777 } }],
    };
    await writeFile(resolve(home, 'crash-operation.json'), JSON.stringify(command));
    const crashing = createLumiDocumentGateway({
      now: () => clock,
      afterSnapshotForTest: async () => {
        process.stdout.write('LUMI_DOCUMENT_CRASH_POINT\n');
        await new Promise((resolve) => setTimeout(resolve, 60000));
      },
    });
    await crashing.apply(projectId, ui, command);
    throw new Error('PARENT_FAILED_TO_KILL_AT_CHECKPOINT');
  } else if (phase === 'read') {
    const saved = JSON.parse(await readFile(marker, 'utf8'));
    clock = saved.clock + 3 * 86400000;
    const state = await gateway.inspect(saved.projectId);
    assert.equal(state.documentId, saved.documentId);
    assert.equal(state.revision, saved.revision);
    assert.equal(state.snapshot.cards.length, 1);
    assert.equal(state.snapshot.frames['draft-one'].x, 160);
    const crashed = JSON.parse(await readFile(resolve(home, 'crash-operation.json'), 'utf8'));
    assert.equal(await gateway.receipt(saved.projectId, crashed.operationId), null);
    assert.deepEqual(await gateway.receipt(saved.projectId, saved.first.operationId), saved.firstReceipt);
    assert.deepEqual(await gateway.apply(saved.projectId, agent, saved.first), saved.firstReceipt);
    assert.deepEqual(await gateway.inspect(saved.projectId), state);
    console.log(
      JSON.stringify({
        phase: 'cold-restart',
        passed: true,
        checks: [
          'same document and node IDs',
          'same revision and frame',
          'strong kill before commit leaves no partial snapshot or receipt',
          'receipt remains after simulated three days',
          'old request replay reads receipt without writing',
        ],
      }),
    );
  } else throw new Error('INVALID_PHASE');
  assert.equal((globalThis as any).__lumiProbeDeniedEgress, 0);
} finally {
  await closeSqliteDb();
}
