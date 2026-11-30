import { fork } from 'node:child_process';
import { once } from 'node:events';
import { writeFile } from 'node:fs/promises';
import path from 'node:path';
import { expect, test } from 'vitest';
import { WorkflowChannel } from '../../apps/desktop/src/main/workflow-channel.js';
import { fixture } from '../helpers.js';

test('a worker disconnect rejects pending and late commands without an uncaught IPC exception', async () => {
  const { dir } = fixture();
  const script = path.join(dir, 'ipc-worker.cjs');
  await writeFile(
    script,
    `process.on('message', (m) => {
    if (m.method === 'ping') process.send({ id: m.id, result: 'pong' });
  });`,
  );
  const worker = fork(script, [], { windowsHide: true, stdio: ['ignore', 'ignore', 'ignore', 'ipc'] });
  const exited = once(worker, 'exit');
  const channel = new WorkflowChannel(worker);
  try {
    await expect(channel.call('ping')).resolves.toBe('pong');
    const pending = expect(channel.call('waiting')).rejects.toThrow('WORKFLOW_PROCESS_UNAVAILABLE');
    worker.disconnect();
    await pending;
    await expect(channel.call('shutdown')).rejects.toThrow('WORKFLOW_PROCESS_UNAVAILABLE');
  } finally {
    if (worker.connected) worker.disconnect();
    await exited;
  }
});
