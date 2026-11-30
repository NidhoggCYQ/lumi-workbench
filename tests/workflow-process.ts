import { fork } from 'node:child_process';
import { once } from 'node:events';
import { randomUUID } from 'node:crypto';
import path from 'node:path';
import { cacheRoot } from './helpers.js';

/** Starts the built workflow service as a child process, the same way the Electron main process does. */
export async function startWorkflow(home: string, approvalKey: string) {
  const source = process.cwd();
  const child = fork(path.join(cacheRoot, 'build/workflow.cjs'), [], {
    cwd: home,
    windowsHide: true,
    stdio: ['ignore', 'ignore', 'ignore', 'ipc'],
    env: {
      SystemRoot: process.env.SystemRoot,
      WINDIR: process.env.WINDIR,
      PATH: path.dirname(process.execPath),
      TEMP: path.join(cacheRoot, 'temp'),
      TMP: path.join(cacheRoot, 'temp'),
    },
  });
  const exited = once(child, 'exit');
  const calls = new Map<string, { resolve: (value: any) => void; reject: (error: Error) => void }>();
  child.on('message', (reply: any) => {
    const pending = calls.get(reply.id);
    if (!pending) return;
    calls.delete(reply.id);
    if (reply.error) pending.reject(new Error(reply.error));
    else pending.resolve(reply.result);
  });
  child.on('exit', () => {
    for (const pending of calls.values()) pending.reject(new Error('TEST_WORKFLOW_EXITED'));
    calls.clear();
  });
  const call = (method: string, params: unknown = {}) =>
    new Promise<any>((resolve, reject) => {
      const id = randomUUID();
      calls.set(id, { resolve, reject });
      child.send({ id, method, params }, (error) => {
        if (!error) return;
        calls.delete(id);
        reject(error);
      });
    });
  try {
    await call('init', { home, approvalKey, source, cacheRoot });
  } catch (error) {
    child.kill();
    await exited;
    throw error;
  }
  return {
    call,
    close: async () => {
      if (!child.connected) {
        await exited;
        return;
      }
      try {
        await call('shutdown');
      } finally {
        if (child.connected) child.disconnect();
        await exited;
      }
    },
  };
}
