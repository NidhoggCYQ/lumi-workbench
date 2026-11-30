import http from 'node:http';
import { appendFileSync, existsSync, readFileSync, openSync, writeFileSync, fsyncSync, closeSync, renameSync } from 'node:fs';
import { createHash, randomUUID } from 'node:crypto';
export type Scenario = 'accepted' | 'ack-loss' | 'reject-429' | 'too-large' | 'malformed';
export class FakeVideoServer {
  private server = http.createServer((req, res) => {
    if (req.method === 'POST' && req.url === '/tasks') {
      this.stats.wirePosts++;
      this.persist();
      this.record({ kind: 'wire-post', number: this.stats.wirePosts });
      const chunks: Buffer[] = [];
      req.on('data', (v: Buffer) => chunks.push(v));
      req.on('end', () => {
        const input = JSON.parse(Buffer.concat(chunks).toString('utf8')) as { attemptId: string };
        this.stats.postsByAttempt[input.attemptId] = (this.stats.postsByAttempt[input.attemptId] ?? 0) + 1;
        if (this.scenario === 'reject-429' || this.scenario === 'too-large') {
          this.persist();
          res.writeHead(this.scenario === 'reject-429' ? 429 : 413, { 'content-type': 'application/json' });
          res.end(JSON.stringify({ error: this.scenario }));
          return;
        }
        const taskId = 'fake-' + randomUUID();
        this.tasks.set(taskId, { taskId, state: 'RUNNING', attemptId: input.attemptId });
        this.stats.accepted++;
        this.stats.chargeLedger.push({ taskId, atoms: '450', scale: 2, currency: 'CNY' });
        this.persist();
        this.record({ kind: 'accepted', taskId, attemptId: input.attemptId });
        if (this.scenario === 'ack-loss') {
          req.socket.destroy();
          return;
        }
        res.writeHead(202, { 'content-type': 'application/json' });
        res.end(this.scenario === 'malformed' ? 'invalid-json' : JSON.stringify({ taskId }));
      });
      return;
    }
    if (req.method === 'GET' && req.url?.startsWith('/tasks/')) {
      this.stats.queries++;
      const task = this.tasks.get(req.url.slice(7));
      if (task && this.fixture) {
        task.state = 'SUCCEEDED';
        this.persist();
        res.writeHead(200, { 'content-type': 'application/json' });
        res.end(JSON.stringify({ ...task, bytes: this.fixture.bytes.length, sha256: this.fixture.sha256 }));
      } else {
        res.writeHead(task ? 200 : 404, { 'content-type': 'application/json' });
        res.end(JSON.stringify(task ?? { error: 'not_found' }));
      }
      return;
    }
    if (req.method === 'GET' && req.url?.startsWith('/results/')) {
      const task = this.tasks.get(req.url.slice(9));
      if (task?.state === 'SUCCEEDED' && this.fixture) {
        this.stats.downloads++;
        this.persist();
        res.writeHead(200, { 'content-type': 'video/mp4', 'content-length': this.fixture.bytes.length });
        res.end(this.fixture.bytes);
        return;
      }
    }
    res.writeHead(404);
    res.end('{}');
  });
  readonly tasks = new Map<string, { taskId: string; state: string; attemptId: string }>();
  readonly stats = {
    wirePosts: 0,
    accepted: 0,
    queries: 0,
    downloads: 0,
    chargeLedger: [] as { taskId: string; atoms: string; scale: number; currency: string }[],
    postsByAttempt: {} as Record<string, number>,
  };
  origin = '';
  private fixture?: { bytes: Buffer; sha256: string };
  constructor(
    public scenario: Scenario = 'accepted',
    private evidenceFile?: string,
    private stateFile?: string,
    fixtureBytes?: Buffer,
  ) {
    if (fixtureBytes) this.fixture = { bytes: fixtureBytes, sha256: createHash('sha256').update(fixtureBytes).digest('hex') };
    if (stateFile && existsSync(stateFile)) {
      const state = JSON.parse(readFileSync(stateFile, 'utf8'));
      if (
        state.version !== 1 ||
        !Array.isArray(state.tasks) ||
        !Array.isArray(state.stats?.chargeLedger) ||
        !Number.isInteger(state.stats?.wirePosts)
      )
        throw new Error('FAKE_PLATFORM_STATE_INVALID');
      Object.assign(this.stats, state.stats);
      for (const task of state.tasks) {
        if (typeof task.taskId !== 'string' || typeof task.attemptId !== 'string') throw new Error('FAKE_PLATFORM_STATE_INVALID');
        this.tasks.set(task.taskId, task);
      }
    }
  }
  // This optional fixture file stands in for the remote platform's durable ledger.
  // It is deliberately separate from Lumi's application database.
  private persist(): void {
    if (!this.stateFile) return;
    const tmp = this.stateFile + '.tmp';
    const fd = openSync(tmp, 'w');
    try {
      writeFileSync(fd, JSON.stringify({ version: 1, stats: this.stats, tasks: [...this.tasks.values()] }));
      fsyncSync(fd);
    } finally {
      closeSync(fd);
    }
    renameSync(tmp, this.stateFile);
  }
  private record(e: unknown): void {
    if (this.evidenceFile) appendFileSync(this.evidenceFile, JSON.stringify(e) + '\n');
  }
  async start(): Promise<this> {
    await new Promise<void>((resolve) => this.server.listen(0, '127.0.0.1', resolve));
    const a = this.server.address();
    if (!a || typeof a === 'string') throw new Error('FAKE_LISTEN');
    this.origin = 'http://127.0.0.1:' + a.port;
    return this;
  }
  async close(): Promise<void> {
    this.server.closeAllConnections();
    await new Promise<void>((resolve, reject) => this.server.close((e) => (e ? reject(e) : resolve())));
  }
}
