import { pathToFileURL } from 'node:url';
// This verified-source probe is not an OS sandbox for arbitrary third-party plugins.
// Network and process-spawn denial is installed before importing upstream code.
import net from 'node:net';
import http from 'node:http';
import https from 'node:https';
import tls from 'node:tls';
import dgram from 'node:dgram';
import cp from 'node:child_process';
import { syncBuiltinESMExports, createRequire } from 'node:module';
const deny = () => {
  throw new Error('LUMI_RUNTIME_CAPABILITY_DENIED');
};
net.Socket.prototype.connect = deny;
net.connect = deny;
net.createConnection = deny;
tls.connect = deny;
dgram.createSocket = deny;
http.request = deny;
http.get = deny;
https.request = deny;
https.get = deny;
globalThis.fetch = deny;
for (const key of ['spawn', 'spawnSync', 'exec', 'execSync', 'execFile', 'execFileSync', 'fork']) cp[key] = deny;
syncBuiltinESMExports();
if (process.argv.includes('--capability-probe')) {
  const results = [];
  for (const [name, fn] of [
    ['fetch', () => fetch('http://127.0.0.1:9')],
    ['http', () => http.request('http://127.0.0.1:9')],
    ['socket', () => net.connect(9, '127.0.0.1')],
    ['process', () => cp.spawn('lumi-forbidden-tool')],
  ]) {
    let denied = false;
    try {
      await fn();
    } catch (e) {
      denied = e.message === 'LUMI_RUNTIME_CAPABILITY_DENIED';
    }
    results.push({ name, denied });
  }
  console.log(JSON.stringify({ results, realNetworkCalls: 0 }));
  if (results.some((r) => !r.denied)) process.exitCode = 1;
} else {
  const req = createRequire(process.env.LUMI_DSH_DEPENDENCY_ANCHOR);
  const { runCli } = await import(pathToFileURL(req.resolve('@deepseek-ai/dsh/lib/bin.js')).href);
  await runCli();
}
