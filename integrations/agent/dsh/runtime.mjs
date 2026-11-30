import { pathToFileURL, fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import { mkdirSync, writeFileSync, readFileSync } from 'node:fs';
import path from 'node:path';

const here = path.dirname(fileURLToPath(import.meta.url));
const pluginUrl = (file) => pathToFileURL(path.join(here, file)).href;

/**
 * Starts the pinned DSH runtime with an isolated home/profile.
 * - onToolRead(params): business tool calls from the conversation (scoped by session).
 * - onModelCall(params): conversation-model calls; returns { mode: 'offline' } or
 *   { mode: 'remote', text, toolCalls, finish, usage }. The DSH process itself has no network.
 */
export async function createIsolatedHarness({ dependencyRoot, home, workspace, onToolRead, onModelCall }) {
  const anchor = path.join(dependencyRoot, 'package.json');
  const req = createRequire(anchor);
  const { DeepSeekHarness } = await import(pathToFileURL(req.resolve('@deepseek-ai/dsh-sdk-client')).href);
  const profileDir = path.join(home, 'profiles/lumi-m0');
  for (const dir of [home, workspace, profileDir, path.join(home, 'tmp'), path.join(home, 'appdata'), path.join(home, 'localappdata')]) {
    mkdirSync(dir, { recursive: true });
  }
  const profile = readFileSync(path.join(here, 'profile.cordis.yml'), 'utf8')
    .replace('__LUMI_MODEL_PLUGIN__', pluginUrl('model-router.mjs'))
    .replace('__LUMI_HOST_PLUGIN__', pluginUrl('host-server.mjs'))
    .replace('__LUMI_TOOLS_PLUGIN__', pluginUrl('business-tools.mjs'));
  writeFileSync(
    path.join(profileDir, 'package.json'),
    JSON.stringify({ name: 'lumi-m0-profile', private: true, version: '1.0.0', dsh: { profile: { bundles: [] } } }),
  );
  writeFileSync(path.join(profileDir, 'cordis.patch.yml'), profile);

  // No API key or personal profile path is ever placed in this environment.
  const env = {
    SystemRoot: process.env.SystemRoot,
    WINDIR: process.env.WINDIR,
    PATH: path.dirname(process.execPath),
    USERPROFILE: home,
    HOME: home,
    APPDATA: path.join(home, 'appdata'),
    LOCALAPPDATA: path.join(home, 'localappdata'),
    TEMP: path.join(home, 'tmp'),
    TMP: path.join(home, 'tmp'),
    DSH_HOME: home,
    DSH_TELEMETRY_DISABLED: '1',
    DSH_AGENTS_HOME: path.join(home, 'agents'),
    LUMI_DSH_DEPENDENCY_ANCHOR: anchor,
  };
  const harness = new DeepSeekHarness({
    dshBin: path.join(here, 'restricted-entry.mjs'),
    profile: 'lumi-m0',
    dshHome: home,
    processCwd: workspace,
    cwd: workspace,
    env,
    provider: 'lumi-local',
    model: 'routed',
    maxTokens: 8000,
    approvalRequests: true,
    initializeTimeoutMs: 20000,
    // Real model turns (several model calls plus tools) can take minutes.
    requestTimeoutMs: 600000,
  });
  harness.client.start();
  harness.client.onRequest(async (method, params) => {
    if (method === 'approval/request') return { outcome: 'rejected' };
    if (method === 'lumi/tool.read' && onToolRead) return onToolRead(params);
    if (method === 'lumi/llm.complete') return onModelCall ? onModelCall(params) : { mode: 'offline' };
    throw new Error('UNSUPPORTED_RUNTIME_REQUEST');
  });
  const startupClient = harness.client;
  try {
    await harness.start();
    return harness;
  } catch (error) {
    writeFileSync(path.join(home, 'startup-error.log'), (startupClient.stderrTail ?? []).join('\n'));
    await harness.close();
    throw error;
  }
}
