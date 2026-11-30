import { test, expect } from 'vitest';
import { Ledger } from '../../services/workflow/src/db/client.js';
import { dispatch } from '../../services/workflow/src/dispatch.js';
import { LocalTransport } from '../../packages/providers/src/local-transport.js';
import { signProof } from '../../packages/domain/src/hash.js';
import { FakeVideoServer } from '../fakes/video-server.js';
import { fixture, workerFile, prepared, review, clock } from '../helpers.js';
test('without native-authority proof creating POST remains zero', async () => {
  const f = fixture(),
    l = new Ledger(workerFile, f.path, f.key),
    s = await new FakeVideoServer().start();
  try {
    const p = await prepared(l, f.key, review(), false);
    await expect(dispatch(l, new LocalTransport(s.origin), p)).rejects.toThrow('APPROVAL_REQUIRED');
    const ch = await l.call('challenge', { batchId: p.batchId, quoteId: 'q-' + p.batchId, now: clock });
    await expect(l.call('approve', { ...ch, proof: '0'.repeat(64), now: clock, origin: 'trusted-user', approved: true })).rejects.toThrow(
      'UNTRUSTED',
    );
    expect(s.stats.wirePosts).toBe(0);
  } finally {
    await l.close();
    await s.close();
  }
});
test('concurrent same attempt sends at most one POST', async () => {
  const f = fixture(),
    l = new Ledger(workerFile, f.path, f.key),
    s = await new FakeVideoServer().start();
  try {
    const p = await prepared(l, f.key);
    await Promise.allSettled([dispatch(l, new LocalTransport(s.origin), p), dispatch(l, new LocalTransport(s.origin), p)]);
    expect(s.stats.wirePosts).toBe(1);
    expect(s.stats.accepted).toBe(1);
  } finally {
    await l.close();
    await s.close();
  }
});
test('lost ack, restart, changed chat and new IDs cannot bypass lineage guard', async () => {
  const f = fixture(),
    s = await new FakeVideoServer('ack-loss').start();
  let l = new Ledger(workerFile, f.path, f.key);
  try {
    const r = review(),
      p = await prepared(l, f.key, r);
    await dispatch(l, new LocalTransport(s.origin), p);
    expect((await l.call('attempt', { attemptId: p.attemptId })).state).toBe('UNKNOWN');
    await l.close();
    l = new Ledger(workerFile, f.path, f.key);
    await l.call('dispatcher', { running: true });
    await expect(dispatch(l, new LocalTransport(s.origin), { ...p, attemptId: 'new-attempt', intentId: 'new-intent' })).rejects.toThrow(
      'GUARDED',
    );
    const clone = review();
    clone.creativeUnitId = r.creativeUnitId;
    const cp = await prepared(l, f.key, clone);
    await expect(dispatch(l, new LocalTransport(s.origin), cp)).rejects.toThrow('GUARDED');
    expect(s.stats.wirePosts).toBe(1);
    expect((await l.call('counters')).unknownReservations).toBe(1);
  } finally {
    await l.close();
    await s.close();
  }
});
test('five accepted plus unknown use a shared account pool; late receipt transfers once', async () => {
  const f = fixture(),
    l = new Ledger(workerFile, f.path, f.key),
    s = await new FakeVideoServer('ack-loss').start();
  try {
    const ids: string[] = [];
    for (let i = 0; i < 5; i++) {
      const r = review();
      r.projectId = 'project-' + i;
      const p = await prepared(l, f.key, r);
      ids.push(p.attemptId);
      await dispatch(l, new LocalTransport(s.origin), p);
      s.scenario = 'accepted';
    }
    const next = await prepared(l, f.key);
    await expect(dispatch(l, new LocalTransport(s.origin), next)).rejects.toThrow('CAPACITY_RESERVED');
    expect(s.stats.wirePosts).toBe(5);
    expect((await l.call('counters')).unknownReservations).toBe(1);
    const task = [...s.tasks.values()].find((t) => t.attemptId === ids[0])!;
    const receipt = { attemptId: ids[0], provider: 'fake', accountScope: 'account-demo', region: 'local', providerTaskId: task.taskId };
    await l.call('receipt', receipt);
    await l.call('receipt', receipt);
    expect(await l.call('counters')).toMatchObject({ cloudActive: 5, unknownReservations: 0 });
    await l.call('terminal', { attemptId: ids[0], state: 'SUCCEEDED' });
    await l.call('terminal', { attemptId: ids[0], state: 'SUCCEEDED' });
    expect((await l.call('counters')).cloudActive).toBe(4);
    await expect(l.call('terminal', { attemptId: ids[0], state: 'FAILED_CONFIRMED' })).rejects.toThrow('CONFLICT');
  } finally {
    await l.close();
    await s.close();
  }
});
test('expired lease and operation hold cannot grant new sending permission', async () => {
  const f = fixture(),
    l = new Ledger(workerFile, f.path, f.key);
  try {
    const p = await prepared(l, f.key);
    await l.call('prepare', p);
    await l.call('hold', { scope: 'parent-account-demo', reason: 'adapter defect' });
    await expect(l.call('sending', p)).rejects.toThrow('HELD');
    await expect(l.call('sending', { ...p, now: clock + 31000 })).rejects.toThrow('FENCED');
  } finally {
    await l.close();
  }
});
test('continue never creates a batch and same origin replay stays one batch', async () => {
  const f = fixture(),
    l = new Ledger(workerFile, f.path, f.key);
  try {
    expect(await l.call('continue', { projectId: 'project-demo', explicitRefs: [] })).toEqual({ status: 'not_found', candidates: [] });
    const r = review();
    await l.call('create', { review: r, sourceEventId: 'source-fixed' });
    await l.call('create', { review: r, sourceEventId: 'source-fixed' });
    expect(await l.call('list')).toHaveLength(1);
    expect((await l.call('continue', { projectId: 'project-demo', explicitRefs: [] })).status).toBe('bound');
    expect(await l.call('list')).toHaveLength(1);
  } finally {
    await l.close();
  }
});
test('approval nonce cannot replay and expired quote cannot create a new approval', async () => {
  const f = fixture(),
    l = new Ledger(workerFile, f.path, f.key);
  try {
    const r = review();
    await prepared(l, f.key, r, false);
    const ch = await l.call('challenge', { batchId: r.batchId, quoteId: 'q-' + r.batchId, now: clock });
    const proof = signProof(f.key, ch.nonce, ch.snapshotHash);
    await l.call('approve', { nonce: ch.nonce, snapshotHash: ch.snapshotHash, proof, now: clock });
    await expect(l.call('approve', { nonce: ch.nonce, snapshotHash: ch.snapshotHash, proof, now: clock })).rejects.toThrow('UNTRUSTED');
    await expect(l.call('challenge', { batchId: r.batchId, quoteId: 'q-' + r.batchId, now: clock + 3600001 })).rejects.toThrow('STALE');
    expect((await l.call('events')).filter((x: any) => x.type === 'quote.received')).toHaveLength(1);
  } finally {
    await l.close();
  }
});

test('a second DB worker cannot take ownership or reset a live dispatcher', async () => {
  const f = fixture(),
    a = new Ledger(workerFile, f.path, f.key);
  await a.ready;
  await a.call('dispatcher', { running: true });
  const b = new Ledger(workerFile, f.path, f.key);
  try {
    await expect(b.ready).rejects.toThrow('DB_OWNER_ACTIVE');
    expect((await a.call('counters')).dispatcher).toBe('RUNNING');
  } finally {
    await b.close();
    await a.close();
  }
});
test('estimated quote stays unapprovable and stale or conflicting receipts are rejected', async () => {
  const f = fixture(),
    l = new Ledger(workerFile, f.path, f.key);
  try {
    const r = review();
    await l.call('create', { review: r, sourceEventId: 'estimate-source' });
    const qr = await l.call('requestQuote', { batchId: r.batchId, quoteRequestId: 'estimate-request' });
    const q = {
      quoteId: 'estimate',
      quoteRequestId: 'estimate-request',
      reviewHash: qr.reviewHash,
      accountScope: r.route.accountScope,
      exactness: 'estimate',
      amount: { atoms: '450', scale: 2, currency: 'CNY' },
      pricingVersion: 'fake-v1',
      unit: 'per-video',
      expiresAt: clock + 60000,
    };
    await l.call('receiveQuote', { quote: q, now: clock });
    await expect(l.call('challenge', { batchId: r.batchId, quoteId: q.quoteId, now: clock })).rejects.toThrow('NOT_EXACT');
    await expect(l.call('receiveQuote', { quote: { ...q, exactness: 'exact' }, now: clock })).rejects.toThrow('CONFLICT');
    await expect(l.call('receiveQuote', { quote: { ...q, accountScope: 'different-account' }, now: clock })).rejects.toThrow('STALE');
    expect(await l.call('list')).toHaveLength(1);
  } finally {
    await l.close();
  }
});
