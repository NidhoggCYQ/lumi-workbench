import http from 'node:http';
export class LocalTransport {
  readonly origin: string;
  constructor(origin: string) {
    const u = new URL(origin);
    if (
      u.protocol !== 'http:' ||
      u.hostname !== '127.0.0.1' ||
      u.pathname !== '/' ||
      u.username ||
      u.password ||
      u.search ||
      u.hash ||
      !u.port
    )
      throw new Error('NETWORK_DENIED');
    this.origin = u.origin;
  }
  async request(method: 'GET' | 'POST', path: string, payload?: unknown, timeoutMs = 30000): Promise<{ status: number; body: unknown }> {
    if (!/^\/(tasks|quote|health)(\/[a-zA-Z0-9_-]+)?$/.test(path)) throw new Error('PATH_DENIED');
    const body = payload === undefined ? undefined : Buffer.from(JSON.stringify(payload));
    return await new Promise((resolve, reject) => {
      const req = http.request(
        new URL(path, this.origin),
        { method, headers: body ? { 'content-type': 'application/json', 'content-length': body.length } : {} },
        (res) => {
          const chunks: Buffer[] = [];
          let size = 0;
          res.on('data', (chunk: Buffer) => {
            size += chunk.length;
            if (size > 1024 * 1024) {
              req.destroy(new Error('RESPONSE_TOO_LARGE'));
              return;
            }
            chunks.push(chunk);
          });
          res.on('end', () => {
            try {
              resolve({ status: res.statusCode ?? 0, body: JSON.parse(Buffer.concat(chunks).toString('utf8')) as unknown });
            } catch (error) {
              reject(error);
            }
          });
          res.on('error', reject);
        },
      );
      // A creating request is never retried, including socket errors and HTTP 429.
      const timer = setTimeout(() => req.destroy(new Error('SUBMIT_DEADLINE_EXCEEDED')), timeoutMs);
      req.once('close', () => clearTimeout(timer));
      req.once('error', reject);
      req.end(body);
    });
  }
}
