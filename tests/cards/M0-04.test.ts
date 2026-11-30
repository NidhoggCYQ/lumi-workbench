import { test, expect } from 'vitest';
import { fork } from 'node:child_process';
import { once } from 'node:events';
import { writeFileSync } from 'node:fs';
import path from 'node:path';
import { Ledger } from '../../services/workflow/src/db/client.js';
import { FakeVideoServer } from '../fakes/video-server.js';
import { fixture, workerFile, childFile, prepared, clock } from '../helpers.js';
test.each([
  { stage: 'before-intent', posts: 0, state: undefined },
  { stage: 'intent-committed', posts: 0, state: 'PREPARED' },
  { stage: 'sending-committed', posts: 0, state: 'UNKNOWN' },
  { stage: 'response-received', posts: 1, state: 'UNKNOWN' },
  { stage: 'receipt-committed', posts: 1, state: 'ACCEPTED' },
])('strong kill at $stage retains correct evidence', async ({ stage, posts, state }) => {
  const f = fixture(),
    server = await new FakeVideoServer('accepted', path.join(f.dir, 'wire.jsonl')).start();
  let ledger = new Ledger(workerFile, f.path, f.key);
  let child: ReturnType<typeof fork> | undefined;
  try {
    const input = await prepared(ledger, f.key);
    await ledger.close();
    child = fork(childFile, [], { stdio: ['ignore', 'pipe', 'pipe', 'ipc'], windowsHide: true });
    let stderr = '';
    child.stderr?.on('data', (chunk) => (stderr += chunk.toString()));
    const reached = new Promise<void>((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('CHECKPOINT_TIMEOUT ' + stderr)), 12000);
      child!.on('message', (m: any) => {
        if (m.error) {
          clearTimeout(timer);
          reject(new Error(m.error));
        }
        if (m.checkpoint === stage) {
          clearTimeout(timer);
          resolve();
        }
      });
      child!.on('error', reject);
    });
    child.send({ workerFile, db: f.path, key: f.key, origin: server.origin, input, stopAt: stage });
    await reached;
    const exit = once(child, 'exit');
    child.kill('SIGKILL');
    await exit;
    ledger = new Ledger(workerFile, f.path, f.key);
    const a = await ledger.call('attempt', { attemptId: input.attemptId });
    expect(a?.state).toBe(state);
    expect(server.stats.wirePosts).toBe(posts);
    expect((await ledger.call('counters')).dispatcher).toBe('STOPPED');
    expect((await ledger.call('integrity')).foreignKeys).toEqual([]);
    writeFileSync(
      path.join(f.dir, 'crash-evidence.json'),
      JSON.stringify(
        {
          stage,
          seed: 'm0-fixed-1',
          wirePosts: server.stats.wirePosts,
          accepted: server.stats.accepted,
          state: a?.state ?? 'NO_INTENT',
          events: await ledger.call('events'),
        },
        null,
        2,
      ),
    );
  } finally {
    if (child && !child.killed) child.kill();
    await ledger.close();
    await server.close();
  }
});
test('SQLite transaction failure leaves no partial row', async () => {
  const f = fixture(),
    l = new Ledger(workerFile, f.path, f.key);
  try {
    await expect(l.call('transactionRollbackProbe')).rejects.toThrow('INJECTED_TX_FAILURE');
    expect(await l.call('hasRollbackProbe')).toBeNull();
  } finally {
    await l.close();
  }
});
