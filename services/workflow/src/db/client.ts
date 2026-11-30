import { Worker } from 'node:worker_threads';
import { randomUUID } from 'node:crypto';
export class Ledger {
  private worker: Worker;
  private pending = new Map<string, { resolve: (v: any) => void; reject: (e: Error) => void }>();
  readonly ready: Promise<void>;
  constructor(workerFile: string, path: string, approvalKey: string, capacity = 5) {
    this.worker = new Worker(workerFile, { workerData: { path, approvalKey, capacity } });
    this.ready = new Promise((resolve, reject) => {
      this.worker.on('message', (m: { ready?: boolean; id?: string; result?: unknown; error?: string }) => {
        if (m.ready) {
          resolve();
          return;
        }
        const h = this.pending.get(m.id ?? '');
        if (!h) return;
        this.pending.delete(m.id!);
        if (m.error) h.reject(new Error(m.error));
        else h.resolve(m.result);
      });
      this.worker.on('error', reject);
      this.worker.on('exit', (code) => {
        const e = new Error('DB_WORKER_EXIT_' + code);
        reject(e);
        for (const p of this.pending.values()) p.reject(e);
        this.pending.clear();
      });
    });
  }
  async call<T = Record<string, any>>(method: string, params: Record<string, unknown> = {}): Promise<T> {
    await this.ready;
    return new Promise((resolve, reject) => {
      const id = randomUUID();
      this.pending.set(id, { resolve, reject });
      this.worker.postMessage({ id, method, params });
    });
  }
  async close(): Promise<void> {
    try {
      await this.ready;
      await this.call('shutdown');
    } catch {
      /* Startup/worker failure stays fail closed. */
    } finally {
      await this.worker.terminate();
    }
  }
}
