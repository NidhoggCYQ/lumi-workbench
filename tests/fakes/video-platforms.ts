import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { randomUUID } from 'node:crypto';

export type PlatformRequest = { method: string; path: string; headers: Record<string, string | string[] | undefined>; body: any };

/**
 * Loopback fake of Volcengine Ark (Seedance) and Alibaba Model Studio (Wan) video task APIs,
 * shaped after their official docs. Paths:
 *   Ark: POST /ark/api/v3/contents/generations/tasks, GET …/tasks/{id}
 *   Wan: POST /wan/api/v1/services/aigc/video-generation/video-synthesis, GET /wan/api/v1/tasks/{id}
 * `mode` controls the next create call: 'ok' | 'reject401' | 'server500' | 'drop' (task created, socket destroyed).
 * Tasks succeed after `succeedAfterPolls` queries and point at /video/{id}.mp4 served from `videoBytes`.
 */
export class FakeVideoPlatforms {
  readonly requests: PlatformRequest[] = [];
  readonly tasks = new Map<string, { channel: 'ark' | 'wan'; polls: number; body: any }>();
  mode: 'ok' | 'reject401' | 'server500' | 'drop' = 'ok';
  succeedAfterPolls = 1;
  origin = '';
  private server: Server;
  private readonly acceptedKey: string;
  private readonly videoBytes: Buffer;

  constructor(acceptedKey: string, videoBytes: Buffer) {
    this.acceptedKey = acceptedKey;
    this.videoBytes = videoBytes;
    this.server = createServer((req, res) => {
      let raw = '';
      req.on('data', (chunk) => (raw += chunk));
      req.on('end', () => {
        const url = req.url ?? '';
        const body = raw ? JSON.parse(raw) : null;
        this.requests.push({ method: req.method ?? '', path: url, headers: req.headers, body });
        const send = (status: number, value: unknown) => {
          res.writeHead(status, { 'content-type': 'application/json' });
          res.end(JSON.stringify(value));
        };
        if (url.startsWith('/video/')) {
          res.writeHead(200, { 'content-type': 'video/mp4', 'content-length': this.videoBytes.length });
          res.end(this.videoBytes);
          return;
        }
        const authorized = req.headers.authorization === 'Bearer ' + this.acceptedKey;
        const isArk = url.startsWith('/ark/'),
          isWan = url.startsWith('/wan/');
        if (
          req.method === 'POST' &&
          (url === '/ark/api/v3/contents/generations/tasks' || url === '/wan/api/v1/services/aigc/video-generation/video-synthesis')
        ) {
          if (!authorized || this.mode === 'reject401') {
            return isArk
              ? send(401, { error: { code: 'AuthenticationError', message: 'invalid api key' } })
              : send(401, { code: 'InvalidApiKey', message: 'Invalid API-key provided.', request_id: randomUUID() });
          }
          if (this.mode === 'server500') return send(500, { message: 'internal' });
          const id = (isArk ? 'cgt-' : '') + randomUUID();
          this.tasks.set(id, { channel: isArk ? 'ark' : 'wan', polls: 0, body });
          if (this.mode === 'drop') {
            req.socket.destroy();
            return;
          }
          return isArk ? send(200, { id }) : send(200, { output: { task_status: 'PENDING', task_id: id }, request_id: randomUUID() });
        }
        const match = /\/tasks\/([^/?]+)$/.exec(url);
        if (req.method === 'GET' && match && (isArk || isWan)) {
          if (!authorized) return send(401, { message: 'invalid key' });
          const task = this.tasks.get(decodeURIComponent(match[1]!));
          if (!task)
            return isArk
              ? send(404, { error: { code: 'NotFound', message: 'task not found' } })
              : send(200, { output: { task_status: 'UNKNOWN' } });
          task.polls += 1;
          const done = task.polls > this.succeedAfterPolls;
          const videoUrl = this.origin + '/video/' + encodeURIComponent(match[1]!) + '.mp4';
          if (isArk) {
            return send(
              200,
              done
                ? {
                    id: match[1],
                    status: 'succeeded',
                    content: { video_url: videoUrl },
                    usage: { completion_tokens: 108000, total_tokens: 108000 },
                  }
                : { id: match[1], status: 'running' },
            );
          }
          const servedModel = String((task.body as any)?.model ?? 'wan3.0-video');
          const duration = Number((task.body as any)?.parameters?.duration ?? 15);
          return send(
            200,
            done
              ? {
                  output: { task_id: match[1], task_status: 'SUCCEEDED', video_url: videoUrl },
                  usage: { served_model: servedModel, duration, output_video_duration: duration },
                }
              : { output: { task_id: match[1], task_status: 'RUNNING' } },
          );
        }
        send(404, { message: 'not found' });
      });
    });
  }

  get creates() {
    return this.requests.filter((r) => r.method === 'POST');
  }

  async start(): Promise<this> {
    await new Promise<void>((resolve) => this.server.listen(0, '127.0.0.1', resolve));
    this.origin = 'http://127.0.0.1:' + (this.server.address() as AddressInfo).port;
    return this;
  }

  async close(): Promise<void> {
    this.server.closeAllConnections();
    await new Promise<void>((resolve) => this.server.close(() => resolve()));
  }
}
