import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';

export type ScriptStep = { tool: { name: string; args: unknown } } | { text: string };
/** Decides the model's next step from the OpenAI-format messages (last user text, tool results so far). */
export type Script = (input: { lastUser: string; toolResults: string[]; history: string }) => ScriptStep;

/** OpenAI-compatible fake whose replies come from a test-supplied script. Loopback only. */
export class ScriptedModel {
  origin = '';
  calls = 0;
  private server: Server;
  private readonly key: string;
  private readonly script: Script;

  constructor(key: string, script: Script) {
    this.key = key;
    this.script = script;
    this.server = createServer((req, res) => {
      let raw = '';
      req.on('data', (chunk) => (raw += chunk));
      req.on('end', () => {
        const send = (status: number, value: unknown) => {
          res.writeHead(status, { 'content-type': 'application/json' });
          res.end(JSON.stringify(value));
        };
        if (req.headers.authorization !== 'Bearer ' + this.key) return send(401, { error: { message: 'bad key' } });
        if (req.url !== '/v1/chat/completions') return send(404, {});
        this.calls += 1;
        const body = JSON.parse(raw);
        const messages: any[] = body.messages;
        const lastUserIndex = messages.map((m) => m.role).lastIndexOf('user');
        const step = this.script({
          lastUser: String(messages[lastUserIndex]?.content ?? ''),
          toolResults: messages
            .slice(lastUserIndex + 1)
            .filter((m) => m.role === 'tool')
            .map((m) => String(m.content)),
          history: messages.map((m) => (typeof m.content === 'string' ? m.content : '')).join('\n'),
        });
        const usage = { prompt_tokens: 100, completion_tokens: 20 };
        if ('tool' in step) {
          return send(200, {
            choices: [
              {
                finish_reason: 'tool_calls',
                message: {
                  role: 'assistant',
                  content: null,
                  tool_calls: [
                    {
                      id: 'call-' + this.calls,
                      type: 'function',
                      function: { name: step.tool.name, arguments: JSON.stringify(step.tool.args) },
                    },
                  ],
                },
              },
            ],
            usage,
          });
        }
        send(200, { choices: [{ finish_reason: 'stop', message: { role: 'assistant', content: step.text } }], usage });
      });
    });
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
