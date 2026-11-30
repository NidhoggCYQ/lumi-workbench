import { openSync, writeFileSync, readFileSync, closeSync, fsyncSync, unlinkSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
// An application process owns the ledger, not an individual chat or DB worker.
// Ambiguous/corrupt owners fail closed. No lock timeout authorizes takeover.
export function acquireOwner(databasePath: string): () => void {
  const file = databasePath + '.owner',
    token = randomUUID();
  const create = () => {
    const fd = openSync(file, 'wx', 0o600);
    try {
      writeFileSync(fd, JSON.stringify({ pid: process.pid, token }));
      fsyncSync(fd);
    } finally {
      closeSync(fd);
    }
  };
  try {
    create();
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code !== 'EEXIST') throw e;
    let reclaim: number;
    try {
      reclaim = openSync(file + '.reclaim', 'wx', 0o600);
    } catch {
      throw new Error('DB_OWNER_RECOVERY_BUSY');
    }
    try {
      let owner: { pid: number; token: string };
      try {
        owner = JSON.parse(readFileSync(file, 'utf8'));
      } catch {
        throw new Error('DB_OWNER_IDENTITY_UNKNOWN');
      }
      if (!Number.isSafeInteger(owner.pid) || owner.pid <= 0 || typeof owner.token !== 'string')
        throw new Error('DB_OWNER_IDENTITY_UNKNOWN');
      let dead = false;
      try {
        process.kill(owner.pid, 0);
      } catch (err) {
        if ((err as NodeJS.ErrnoException).code === 'ESRCH') dead = true;
      }
      if (!dead) throw new Error('DB_OWNER_ACTIVE');
      // Serialized reclaim, re-read identity immediately before unlink.
      const latest = JSON.parse(readFileSync(file, 'utf8'));
      if (latest.pid !== owner.pid || latest.token !== owner.token) throw new Error('DB_OWNER_CHANGED');
      unlinkSync(file);
      create();
    } finally {
      closeSync(reclaim);
      unlinkSync(file + '.reclaim');
    }
  }
  let released = false;
  return () => {
    if (released) return;
    const owner = JSON.parse(readFileSync(file, 'utf8'));
    if (owner.token !== token || owner.pid !== process.pid) throw new Error('DB_OWNER_CHANGED');
    unlinkSync(file);
    released = true;
  };
}
