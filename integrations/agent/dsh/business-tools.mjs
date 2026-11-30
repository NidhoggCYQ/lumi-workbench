import { readFileSync } from 'node:fs';
const definitions = JSON.parse(readFileSync(new URL('./tools.json', import.meta.url), 'utf8'));
export const name = 'lumi-business-read-tools';
export const inject = ['tools', 'lumiBusinessHost'];
export function apply(ctx) {
  for (const definition of definitions)
    ctx.tools.register({
      ...definition,
      output: {
        schema: { type: 'object' },
        // Never use deferContext: returned project/story text stays tool DATA.
        render: (_args, value) => [{ type: 'text', text: JSON.stringify(value) }],
      },
      execute: async (args, exec) => {
        exec.signal.throwIfAborted();
        const sessionId = exec.agent?.session?.id;
        if (!sessionId) throw new Error('LUMI_SESSION_REQUIRED');
        return ctx.lumiBusinessHost.read(
          { sessionId: String(sessionId), callId: String(exec.callId), tool: definition.name, args },
          exec.signal,
        );
      },
    });
}
