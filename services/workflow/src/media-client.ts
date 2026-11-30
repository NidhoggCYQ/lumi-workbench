import { fork, type ChildProcess } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
export class MediaClient {
  private child: ChildProcess;
  private readonly exited: Promise<void>;
  private pending = new Map<string, { resolve: (value: any) => void; reject: (error: Error) => void }>();
  readonly ready: Promise<any>;
  get available() {
    return this.child.connected && this.child.exitCode === null && this.child.signalCode === null;
  }
  constructor(options: { cacheRoot: string; home: string; packaged?: boolean }) {
    const work = path.join(options.cacheRoot, 'beatdesign-work');
    const temp = process.env.TEMP ?? path.join(options.cacheRoot, 'temp');
    const entry = options.packaged ? 'scripts/lumi-media-worker.mjs' : 'scripts/lumi-media-worker.mts';
    const imports = ['--import', pathToFileURL(path.join(work, 'scripts/lumi-media-offline.mjs')).href];
    if (!options.packaged) imports.push('--import', pathToFileURL(path.join(work, 'node_modules/tsx/dist/loader.mjs')).href);
    this.child = fork(path.join(work, entry), [], {
      execPath: process.execPath,
      execArgv: imports,
      cwd: work,
      windowsHide: true,
      stdio: ['ignore', 'pipe', 'pipe', 'ipc'],
      env: {
        SystemRoot: process.env.SystemRoot,
        WINDIR: process.env.WINDIR,
        PATH: path.dirname(process.execPath),
        TEMP: temp,
        TMP: temp,
        BEATDESIGN_DATA_DIR: options.home,
      },
    });
    this.child.stdout?.resume();
    this.child.stderr?.resume();
    this.exited = new Promise((resolve) => {
      this.child.once('exit', () => resolve());
      this.child.once('error', () => resolve());
    });
    this.child.on('message', (m: any) => {
      const call = this.pending.get(m.id);
      if (!call) return;
      this.pending.delete(m.id);
      m.error ? call.reject(new Error(m.error)) : call.resolve(m.result);
    });
    this.child.on('error', () => {
      for (const call of this.pending.values()) call.reject(new Error('MEDIA_PROCESS_UNAVAILABLE'));
      this.pending.clear();
    });
    this.child.on('exit', () => {
      for (const call of this.pending.values()) call.reject(new Error('MEDIA_PROCESS_EXITED'));
      this.pending.clear();
    });
    this.ready = this.call('init');
  }
  call(method: string, params: unknown = {}): Promise<any> {
    if (!this.child.connected) return Promise.reject(new Error('MEDIA_PROCESS_UNAVAILABLE'));
    return new Promise((resolve, reject) => {
      const id = randomUUID();
      this.pending.set(id, { resolve, reject });
      this.child.send({ id, method, params }, (error) => {
        if (error) {
          this.pending.delete(id);
          reject(new Error('MEDIA_PROCESS_UNAVAILABLE'));
        }
      });
    });
  }
  async close() {
    try {
      if (this.child.connected) await this.call('shutdown');
    } finally {
      await this.exited;
    }
  }
}
