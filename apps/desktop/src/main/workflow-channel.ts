import type { ChildProcess } from 'node:child_process';
import { randomUUID } from 'node:crypto';

const unavailable = () => new Error('WORKFLOW_PROCESS_UNAVAILABLE');

export class WorkflowChannel {
  private readonly pending = new Map<string, { resolve: (value: any) => void; reject: (error: Error) => void }>();
  private disconnected = false;

  constructor(private readonly worker: ChildProcess) {
    const fail = () => {
      this.disconnected = true;
      for (const request of this.pending.values()) request.reject(unavailable());
      this.pending.clear();
    };
    worker.on('error', fail);
    worker.once('disconnect', fail);
    worker.once('exit', fail);
    worker.on('message', (reply: { id?: string; result?: unknown; error?: string }) => {
      const id = reply?.id;
      if (!id) return;
      const request = this.pending.get(id);
      if (!request) return;
      this.pending.delete(id);
      if (reply.error) request.reject(new Error(reply.error));
      else request.resolve(reply.result);
    });
  }

  call(method: string, params: unknown = {}): Promise<any> {
    if (this.disconnected || !this.worker.connected) return Promise.reject(unavailable());
    return new Promise((resolve, reject) => {
      const id = randomUUID();
      this.pending.set(id, { resolve, reject });
      const fail = () => {
        if (this.pending.delete(id)) reject(unavailable());
      };
      try {
        this.worker.send({ id, method, params }, (error) => {
          if (error) fail();
        });
      } catch {
        fail();
      }
    });
  }
}
