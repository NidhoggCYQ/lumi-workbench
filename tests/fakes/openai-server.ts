import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';

export type RecordedRequest = { method: string; path: string; authorization: string | undefined; body: any };

/**
 * Loopback-only fake of an OpenAI-compatible chat API. Scripted behaviour:
 * - GET  /v1/models                → two model ids
 * - POST /v1/chat/completions      → if the user asks to read a story and no tool result is present yet,
 *   request the `lumi_context_read` tool; otherwise reply with text that echoes what it saw.
 * - Any request whose bearer token is not `acceptedKey` gets HTTP 401.
 */
export class FakeOpenAiServer {
  readonly requests: RecordedRequest[] = [];
  origin = '';
  private server: Server;

  constructor(private readonly acceptedKey: string) {
    this.server = createServer((req, res) => {
      let raw = '';
      req.on('data', (chunk) => (raw += chunk));
      req.on('end', () => {
        const body = raw ? JSON.parse(raw) : null;
        const authorization = req.headers.authorization;
        this.requests.push({ method: req.method ?? '', path: req.url ?? '', authorization, body });
        const send = (status: number, value: unknown) => {
          res.writeHead(status, { 'content-type': 'application/json' });
          res.end(JSON.stringify(value));
        };
        if (authorization !== 'Bearer ' + this.acceptedKey) return send(401, { error: { message: 'invalid key' } });
        if (req.method === 'GET' && req.url === '/v1/models') {
          return send(200, { data: [{ id: 'fake-gpt' }, { id: 'fake-gpt-mini' }] });
        }
        if (req.method === 'POST' && req.url === '/v1/chat/completions') return send(200, this.reply(body));
        send(404, { error: { message: 'not found' } });
      });
    });
  }

  private reply(body: any) {
    const messages: any[] = body.messages ?? [];
    const lastUser = [...messages].reverse().find((message) => message.role === 'user');
    const userIndex = messages.lastIndexOf(lastUser);
    const toolResult = messages.slice(userIndex + 1).find((message) => message.role === 'tool');
    const wantsStory = /读取工具替换/.test(String(lastUser?.content ?? ''));
    const usage = { prompt_tokens: 1200, completion_tokens: 300 };
    if (wantsStory && !toolResult && (body.tools ?? []).some((tool: any) => tool.function?.name === 'lumi_context_read')) {
      return {
        choices: [
          {
            finish_reason: 'tool_calls',
            message: {
              role: 'assistant',
              content: null,
              tool_calls: [
                { id: 'call-1', type: 'function', function: { name: 'lumi_context_read', arguments: '{"storyId":"tool-replace"}' } },
              ],
            },
          },
        ],
        usage,
      };
    }
    const sawStory = toolResult ? String(toolResult.content).includes('工具替换') : false;
    const system = messages.find((message) => message.role === 'system');
    const content =
      '真实模型回复：已收到「' +
      String(lastUser?.content ?? '') +
      '」' +
      (sawStory ? '，并读到了工具替换剧情全文。' : '。') +
      (system ? '（有系统提示）' : '');
    return { choices: [{ finish_reason: 'stop', message: { role: 'assistant', content } }], usage };
  }

  async start(): Promise<this> {
    await new Promise<void>((resolve) => this.server.listen(0, '127.0.0.1', resolve));
    this.origin = 'http://127.0.0.1:' + (this.server.address() as AddressInfo).port;
    return this;
  }

  async close(): Promise<void> {
    await new Promise<void>((resolve) => this.server.close(() => resolve()));
  }
}
