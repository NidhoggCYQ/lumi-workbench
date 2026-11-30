// Composition around the pinned MIT-licensed DSH server, not a replacement SDK.
// Keep upstream session/approval/shutdown semantics; add one private scoped
// host tool channel (reads plus explicitly handed-off local media edits) on its existing stdio transport. No HTTP port is opened.
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
const req = createRequire(process.env.LUMI_DSH_DEPENDENCY_ANCHOR);
const cli = createRequire(req.resolve('@deepseek-ai/dsh/lib/bin.js'));
const minimal = createRequire(cli.resolve('@deepseek-ai/dsh-sdk-minimal/package.json'));
const { HarnessSdkJsonRpcServer } = await import(pathToFileURL(minimal.resolve('@deepseek-ai/dsh-sdk-jsonrpc-server')).href);
const { JsonRpcLineTransport } = await import(pathToFileURL(req.resolve('@deepseek-ai/dsh-sdk-protocol')).href);
export const name = 'lumi-sdk-host';
export const inject = ['agents', 'workingDirectory'];
export function apply(ctx) {
  const transport = new JsonRpcLineTransport(process.stdin, process.stdout);
  const server = new HarnessSdkJsonRpcServer(ctx, transport, { maxTokensAsSuccess: false });
  const lifetime = new AbortController();
  ctx.provide('sdkSessionActivation', { ready: true });
  ctx.provide('lumiBusinessHost', {
    read: (params, signal) => transport.request('lumi/tool.read', params, AbortSignal.any([lifetime.signal, signal])),
    // Conversation-model calls leave this network-less process only through the host channel.
    model: (params, signal) =>
      transport.request('lumi/llm.complete', params, signal ? AbortSignal.any([lifetime.signal, signal]) : lifetime.signal),
  });
  let exiting;
  transport.onRequest(async (method, params) => {
    if (method === 'initialize') await ctx.get('loader')?.await();
    const result = await server.handleRequest(method, params);
    if (method === 'shutdown')
      setImmediate(() => {
        exiting ??= (async () => {
          await transport.flush();
          await ctx.root.fiber.dispose();
          process.exit(0);
        })().catch(() => process.exit(1));
      });
    return result;
  });
  ctx.effect(() => {
    transport.start();
    return async () => {
      lifetime.abort();
      await server.shutdown();
      transport.close();
    };
  }, 'lumi.sdk.serve');
}
