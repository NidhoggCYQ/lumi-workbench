import { randomBytes } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { expect, test } from 'vitest';
import { fixture } from '../helpers.js';
import { startWorkflow } from '../workflow-process.js';

test('update preparation holds new submissions and backs up a checked ledger into the profile', async () => {
  const { dir } = fixture();
  const workflow = await startWorkflow(dir, randomBytes(32).toString('hex'));
  try {
    await expect(workflow.call('softwareUpdateBackup')).rejects.toThrow('UPDATE_HOLD_REQUIRED');
    await workflow.call('softwareUpdateHold', { enabled: true });
    expect(await workflow.call('softwareUpdateActive')).toBe(0);
    const result = await workflow.call('softwareUpdateBackup');
    expect(path.dirname(result.file)).toBe(path.join(dir, 'backups'));
    expect((await readFile(result.file)).subarray(0, 16).toString('ascii')).toBe('SQLite format 3\0');
    await workflow.call('softwareUpdateHold', { enabled: false });
    await expect(workflow.call('softwareUpdateBackup')).rejects.toThrow('UPDATE_HOLD_REQUIRED');
  } finally {
    await workflow.close();
  }
});
