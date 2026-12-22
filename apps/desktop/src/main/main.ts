import { app, BrowserWindow, ipcMain, dialog, Menu, protocol, session, safeStorage, shell, Tray } from 'electron';
import { fork, type ChildProcess } from 'node:child_process';
import path from 'node:path';
import { readFileSync, mkdirSync, writeFileSync, existsSync, renameSync } from 'node:fs';
import { randomBytes, randomUUID } from 'node:crypto';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { signProof } from '../../../../packages/domain/src/hash.js';
import { startMcpPipe } from './mcp-pipe.js';
import { videoMediaRequest } from './media-protocol.js';
import { runVideoQuality } from './quality-window.js';
import { WorkflowChannel } from './workflow-channel.js';
import { desktopUpdater } from './update-controller.js';

protocol.registerSchemesAsPrivileged([
  { scheme: 'lumi-media', privileges: { standard: true, secure: true, stream: true, supportFetchAPI: true, corsEnabled: true } },
]);
const sourceArg = process.argv.indexOf('--lumi-source');
const packaged = app.isPackaged;
const applicationId = 'com.lumi.workbench.v1';
const source = packaged
  ? path.join(process.resourcesPath, 'lumi')
  : (process.env.LUMI_SOURCE_ROOT ?? (sourceArg >= 0 ? process.argv[sourceArg + 1] : undefined));
if (!source) throw new Error('EXPLICIT_DEVELOPMENT_SOURCE_REQUIRED');
const version = packaged
  ? app.getVersion()
  : (JSON.parse(readFileSync(path.join(source, 'package.json'), 'utf8')) as { version: string }).version;
const backgroundTest = process.env.LUMI_BACKGROUND_TEST === '1';
if (packaged) {
  const userData = path.join(app.getPath('appData'), applicationId);
  mkdirSync(userData, { recursive: true });
  app.setPath('userData', userData);
}
const cfg = packaged
  ? { cacheRoot: source, node: path.join(source, 'runtimes', 'node.exe') }
  : (JSON.parse(readFileSync(path.join(source, '.local/dev-paths.json'), 'utf8')) as { cacheRoot: string; node: string });
const build = path.join(cfg.cacheRoot, 'build');
const appIcon = path.join(build, 'renderer/branding/lumi-app.ico');
const profile =
  (backgroundTest ? process.env.LUMI_TEST_PROFILE : undefined) ??
  (packaged ? app.getPath('userData') : path.join(cfg.cacheRoot, 'profiles/desktop-m0'));
const temp = path.join(profile, 'temp');
mkdirSync(temp, { recursive: true });
app.setPath('userData', packaged ? profile : path.join(profile, 'electron'));
app.setPath('sessionData', path.join(profile, 'chromium'));
app.setAppUserModelId(packaged ? applicationId : 'local.lumi.workbench.m0');
if (!app.requestSingleInstanceLock()) app.exit(0);
const approvalKey = randomBytes(32).toString('hex');
let worker: ChildProcess,
  win: BrowserWindow,
  closing = false;
let mcpPipe: ReturnType<typeof startMcpPipe> | undefined;
let stopVideoQuality: (() => void) | undefined;
let tray: Tray | undefined;
let trayTimer: ReturnType<typeof setInterval> | undefined;
let quitRequested = false;
let shutdownRequest: Promise<void> | undefined;
let workflow: WorkflowChannel | undefined;

function showWindow() {
  if (!backgroundTest && win && !win.isDestroyed()) {
    win.show();
    win.focus();
  }
}

function setupTray() {
  win.on('close', (event) => {
    if (closing) return;
    event.preventDefault();
    app.quit();
  });
  if (backgroundTest) return;
  tray = new Tray(appIcon);
  tray.setToolTip('噜咪工作台');
  tray.setContextMenu(
    Menu.buildFromTemplate([
      { label: '打开', click: showWindow },
      { label: '退出', click: () => app.quit() },
    ]),
  );
  tray.on('double-click', showWindow);
  const refreshTray = () => {
    void call('videoActiveCount')
      .then((count: number) => {
        tray?.setToolTip(count ? `噜咪工作台 · 生成中 ${count} 条` : '噜咪工作台');
      })
      .catch(() => undefined);
  };
  refreshTray();
  trayTimer = setInterval(refreshTray, 3000);
}

const loginOptions = { path: process.execPath, args: packaged ? [] : [path.join(build, 'main.cjs'), '--lumi-source', source] };
function call(method: string, params: unknown = {}): Promise<any> {
  return workflow?.call(method, params) ?? Promise.reject(new Error('WORKFLOW_PROCESS_UNAVAILABLE'));
}

function shutdown() {
  shutdownRequest ??= (async () => {
    if (trayTimer) clearInterval(trayTimer);
    tray?.destroy();
    tray = undefined;
    mcpPipe?.close();
    stopVideoQuality?.();
    if (worker && worker.exitCode === null && worker.signalCode === null) {
      let fallback: ReturnType<typeof setTimeout> | undefined;
      const exited = new Promise<void>((resolve) => worker.once('exit', () => resolve()));
      const timeout = new Promise<void>((resolve) => {
        fallback = setTimeout(() => {
          worker.kill();
          resolve();
        }, 8000);
      });
      void call('shutdown').catch(() => {
        if (worker.connected) worker.disconnect();
      });
      await Promise.race([exited, timeout]);
      clearTimeout(fallback);
    }
    closing = true;
  })();
  return shutdownRequest;
}

// ---- Conversation-model API keys --------------------------------------------------------
// Encrypted with Electron safeStorage (Windows DPAPI, current user) in this profile only.
// The renderer can set or remove a key but never read it back; the decrypted keys are pushed
// to the workflow service, which is the only process that calls model providers.
const AI_PROVIDERS = ['deepseek', 'qwen', 'kimi', 'glm', 'claude', 'gpt', 'gemini', 'custom'];
const VIDEO_CHANNELS = ['seedance', 'wan'];
const STORE_IDS = [...AI_PROVIDERS, ...VIDEO_CHANNELS.map((c) => 'video:' + c)];
const keyFile = path.join(profile, 'secrets', 'ai-keys.json');

function readKeyStore(): Record<string, string> {
  if (!existsSync(keyFile)) return {};
  const stored = JSON.parse(readFileSync(keyFile, 'utf8')) as Record<string, string>;
  const keys: Record<string, string> = {};
  for (const [provider, cipher] of Object.entries(stored)) {
    if (!STORE_IDS.includes(provider)) continue;
    try {
      keys[provider] = safeStorage.decryptString(Buffer.from(cipher, 'base64'));
    } catch {
      // Unreadable (e.g. copied from another Windows user): treat as not stored.
    }
  }
  return keys;
}

function writeKeyStore(keys: Record<string, string>): void {
  const stored: Record<string, string> = {};
  for (const [provider, key] of Object.entries(keys)) {
    stored[provider] = safeStorage.encryptString(key).toString('base64');
  }
  mkdirSync(path.dirname(keyFile), { recursive: true });
  const temp = keyFile + '.tmp';
  writeFileSync(temp, JSON.stringify(stored));
  renameSync(temp, keyFile);
}

async function pushKeys(): Promise<void> {
  const all = safeStorage.isEncryptionAvailable() ? readKeyStore() : {};
  const aiKeys: Record<string, string> = {},
    videoKeys: Record<string, string> = {};
  for (const [id, key] of Object.entries(all)) {
    if (id.startsWith('video:')) videoKeys[id.slice(6)] = key;
    else aiKeys[id] = key;
  }
  await call('setSecrets', { aiKeys, videoKeys });
}

async function setVideoKey(input: any): Promise<unknown> {
  const channel = String(input?.channel ?? '');
  const key = typeof input?.key === 'string' ? input.key.trim() : '';
  if (!VIDEO_CHANNELS.includes(channel)) throw new Error('VIDEO_CHANNEL_UNKNOWN');
  if (key.length > 400 || /\s/.test(key)) throw new Error('AI_KEY_FORMAT_INVALID');
  if (!safeStorage.isEncryptionAvailable()) throw new Error('SECURE_STORAGE_UNAVAILABLE');
  const keys = readKeyStore();
  if (key) keys['video:' + channel] = key;
  else delete keys['video:' + channel];
  writeKeyStore(keys);
  await pushKeys();
  return (await call('videoSettings')).keys;
}

async function setAiKey(input: any): Promise<unknown> {
  const provider = String(input?.provider ?? '');
  const key = typeof input?.key === 'string' ? input.key.trim() : '';
  if (!AI_PROVIDERS.includes(provider)) throw new Error('AI_PROVIDER_UNKNOWN');
  if (key.length > 400 || /\s/.test(key)) throw new Error('AI_KEY_FORMAT_INVALID');
  if (!safeStorage.isEncryptionAvailable()) throw new Error('SECURE_STORAGE_UNAVAILABLE');
  const keys = readKeyStore();
  if (key) keys[provider] = key;
  else delete keys[provider];
  writeKeyStore(keys);
  await pushKeys();
  return (await call('aiSettings')).keys;
}
async function start() {
  await app.whenReady();
  session.defaultSession.webRequest.onBeforeRequest((details, cb) => {
    const u = new URL(details.url);
    let permitted = ['devtools:', 'data:', 'blob:', 'lumi-media:'].includes(u.protocol);
    if (u.protocol === 'file:') {
      const requested = path.resolve(fileURLToPath(u));
      permitted = ['renderer', 'canvas', 'qc'].some((folder) => {
        const relative = path.relative(path.join(build, folder), requested);
        return relative !== '' && !relative.startsWith('..') && !path.isAbsolute(relative);
      });
    }
    cb({ cancel: !permitted });
  });
  worker = fork(path.join(build, 'workflow.cjs'), [], {
    execPath: cfg.node,
    windowsHide: true,
    cwd: profile,
    stdio: ['ignore', 'pipe', 'pipe', 'ipc'],
    env: {
      SystemRoot: process.env.SystemRoot,
      WINDIR: process.env.WINDIR,
      LOCALAPPDATA: process.env.LOCALAPPDATA,
      PATH: [path.dirname(cfg.node), process.env.PATH].filter(Boolean).join(path.delimiter),
      TEMP: temp,
      TMP: temp,
    },
  });
  workflow = new WorkflowChannel(worker);
  worker.stdout?.resume();
  worker.stderr?.resume();
  // Desktop location comes from Windows (Known Folder), never a hard-coded drive or USERPROFILE\Desktop.
  await call('init', {
    home: path.join(profile, 'workflow'),
    source,
    cacheRoot: cfg.cacheRoot,
    approvalKey,
    desktopDir: backgroundTest ? path.join(profile, 'desktop') : app.getPath('desktop'),
    referenceInbox:
      packaged && !backgroundTest ? path.resolve(process.resourcesPath, '..', '自定义参考图') : path.join(profile, '自定义参考图'),
    production: packaged,
  });
  await pushKeys();
  // External AI apps (MCP) connect through a private local pipe; see mcp-pipe.ts.
  mcpPipe = startMcpPipe(profile, call);
  protocol.handle(
    'lumi-media',
    videoMediaRequest(
      (jobId) => call('videoJob', { jobId }),
      (projectId, episodeId) => call('episodeGet', { projectId, episodeId }),
    ),
  );
  stopVideoQuality = runVideoQuality(build, profile, call);
  const updater = desktopUpdater(source!, packaged && !backgroundTest, call, shutdown);
  win = new BrowserWindow({
    width: 1440,
    height: 900,
    minWidth: 760,
    minHeight: 620,
    show: false,
    title: '噜咪工作台',
    icon: appIcon,
    backgroundColor: '#f7f7fa',
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(build, 'preload.cjs'),
      offscreen: backgroundTest,
      backgroundThrottling: false,
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webSecurity: true,
    },
  });
  setupTray();
  const indexURL = pathToFileURL(path.join(build, 'renderer/index.html')).href;
  session.defaultSession.setPermissionRequestHandler((contents, permission, done, details) => {
    done(
      permission === 'clipboard-sanitized-write' &&
        contents === win.webContents &&
        details.isMainFrame &&
        details.requestingUrl === indexURL,
    );
  });
  session.defaultSession.setPermissionCheckHandler(
    (contents, permission, _origin, details) =>
      permission === 'clipboard-sanitized-write' &&
      contents === win.webContents &&
      details.isMainFrame === true &&
      details.requestingUrl === indexURL,
  );
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.webContents.on('will-navigate', (e, url) => {
    if (url !== indexURL) e.preventDefault();
  });
  const methods = new Set([
    'mediaOpen',
    'mediaInspect',
    'mediaSave',
    'mediaPause',
    'mediaResume',
    'mediaHeartbeat',
    'mediaReceipt',
    'mediaClose',
    'overview',
    'createProject',
    'newChat',
    'getChat',
    'deleteChat',
    'saveDraft',
    'bindBatch',
    'chat',
    'materials',
    'material',
    'saveMaterial',
    'resetMaterial',
    'materialRevisions',
    'workflowGraph',
    'saveWorkflowGraph',
    'resetWorkflowGraph',
    'inspectBatch',
    'confirmProductionPlan',
    'renewSimulationQuote',
    'demoDraft',
    'approveDemo',
    'reconcileDemo',
    'receiveSimulationResult',
    'previewSimulationResult',
    'reviewSimulationResult',
    'archiveSimulationResult',
    'paths',
    'aiSettings',
    'saveAiSettings',
    'setAiKey',
    'aiTest',
    'aiUsage',
    'videoSettings',
    'saveVideoSettings',
    'setVideoKey',
    'videoJobs',
    'videoBilling',
    'revealVideo',
    'externalAccess',
    'videoAttachTask',
    'videoMarkNotCreated',
    'videoSetTitle',
    'videoSetCover',
    'videoReview',
    'dailyRows',
    'dailyEdit',
    'dailyDeleteDrafts',
    'dailySync',
    'analysisOpen',
    'analysisSheet',
    'analysisPreview',
    'analysisSave',
    'analysisList',
    'analysisLoad',
    'analysisHighlights',
    'analysisReview',
    'analysisOpenLink',
    'analysisExport',
    'analysisTemplate',
    'analysisStrategy',
    'analysisSaveStrategy',
    'analysisSetCategory',
    'analysisPlan',
    'analysisExportOrganized',
    'videoReviewRecord',
    'videoPublishAccounts',
    'videoSaveAccounts',
    'videoImportReference',
    'videoCanvasQuote',
    'videoCanvasResults',
    'backgroundSettings',
    'saveBackgroundSettings',
    'softwareUpdateStatus',
    'softwareUpdateCheck',
    'softwareUpdateInstall',
    'softwareUpdateLater',
    'episodesList',
    'episodeGet',
    'episodeUpsert',
    'episodeDelete',
    'episodeAssetsList',
    'episodeAssetSave',
    'episodeAssetImport',
    'episodeAssetDelete',
    'episodeVoicesList',
    'episodeVoiceImport',
    'episodeVoiceSetDefault',
    'episodeVoiceDelete',
    'episodeVoiceData',
    'episodeQuoteBatch',
    'episodeConfirmQuote',
    'episodeCompose',
    'episodeCompile',
    'episodeRevealFile',
  ]);
  let approvalBusy = false;
  ipcMain.handle('lumi:command', async (event, method: string, p: any) => {
    if (event.sender !== win.webContents || event.senderFrame !== win.webContents.mainFrame || event.senderFrame.url !== indexURL)
      throw new Error('UNTRUSTED_IPC_ORIGIN');
    const maxPayloadBytes =
      method === 'episodeAssetImport' || method === 'episodeVoiceImport' || method === 'analysisOpen'
        ? 24 * 1024 * 1024
        : method === 'mediaSave'
          ? 2 * 1024 * 1024
          : method === 'saveMaterial' ||
              method === 'saveWorkflowGraph' ||
              method === 'episodeUpsert' ||
              method === 'episodeAssetSave' ||
              method === 'analysisSetCategory' ||
              method === 'analysisPlan' ||
              method === 'analysisExport' ||
              method === 'analysisReview' ||
              method === 'analysisSaveStrategy'
            ? 512 * 1024
            : 16000;
    if (!methods.has(method) || Buffer.byteLength(JSON.stringify(p), 'utf8') > maxPayloadBytes) throw new Error('IPC_COMMAND_INVALID');
    if (method === 'paths') return { source, cache: cfg.cacheRoot, profile, production: packaged, version };
    if (method === 'setAiKey') return setAiKey(p);
    if (method === 'setVideoKey') return setVideoKey(p);
    if (method === 'backgroundSettings' || method === 'saveBackgroundSettings') {
      if (method === 'saveBackgroundSettings') {
        if (typeof p?.openAtLogin !== 'boolean') throw new Error('LOGIN_SETTINGS_INVALID');
        if (backgroundTest) throw new Error('NATIVE_UI_REQUIRES_FOREGROUND_VALIDATION');
        app.setLoginItemSettings({ ...loginOptions, openAtLogin: p.openAtLogin });
      }
      return { openAtLogin: !backgroundTest && app.getLoginItemSettings(loginOptions).openAtLogin };
    }
    if (method === 'softwareUpdateStatus') return updater.status();
    if (method === 'softwareUpdateCheck') return updater.check();
    if (method === 'softwareUpdateInstall') return updater.install();
    if (method === 'softwareUpdateLater') return updater.later();
    if (method === 'externalAccess') {
      // The command an external AI app runs to start the MCP bridge (no secrets in it; the token stays in the profile).
      return {
        node: cfg.node,
        script: path.join(source!, 'integrations', 'mcp', 'lumi-mcp.mjs'),
        connectionFile: mcpPipe?.connectionFile ?? null,
        running: Boolean(mcpPipe),
      };
    }
    if (method === 'analysisOpenLink') {
      const { url } = await call(method, p);
      if (!backgroundTest) await shell.openExternal(url);
      return { opened: true };
    }
    if (method === 'revealVideo') {
      // Path comes from the ledger record of a saved job, never from the renderer.
      const job = await call('videoJob', { jobId: String(p?.jobId ?? '') });
      if (job.state !== 'SAVED') throw new Error('VIDEO_FILE_NOT_AVAILABLE');
      const derivatives = Array.isArray(job.derivativePaths) ? (job.derivativePaths as string[]) : [];
      const target = derivatives.find((file) => typeof file === 'string' && existsSync(file)) ?? job.filePath;
      if (!target || !existsSync(target)) throw new Error('VIDEO_FILE_NOT_AVAILABLE');
      if (process.env.LUMI_BACKGROUND_TEST !== '1') shell.showItemInFolder(target);
      return { revealed: true, path: target };
    }
    if (method === 'episodeRevealFile') {
      const ep = await call('episodeGet', { projectId: String(p?.projectId ?? ''), episodeId: String(p?.episodeId ?? '') });
      const kind = p?.kind === 'clean' ? 'clean' : 'subtitled';
      const target = kind === 'clean' ? (ep.composedPath ?? ep.composedSubtitledPath) : (ep.composedSubtitledPath ?? ep.composedPath);
      if (!target || !existsSync(target)) throw new Error('VIDEO_FILE_NOT_AVAILABLE');
      if (process.env.LUMI_BACKGROUND_TEST !== '1') shell.showItemInFolder(target);
      return { revealed: true, path: target };
    }
    if (method === 'saveAiSettings') {
      const result = await call('saveAiSettings', p);
      if (result.keysCleared?.length) {
        const keys = readKeyStore();
        for (const provider of result.keysCleared) delete keys[provider];
        writeKeyStore(keys);
        await pushKeys();
      }
      return result;
    }
    if (method === 'approveDemo') {
      if (process.env.LUMI_BACKGROUND_TEST === '1') throw new Error('NATIVE_UI_REQUIRES_FOREGROUND_VALIDATION');
      if (approvalBusy) throw new Error('APPROVAL_DIALOG_BUSY');
      approvalBusy = true;
      try {
        const ch = await call('challenge', { projectId: p.projectId, batchId: p.batchId });
        const decision = await dialog.showMessageBox(win, {
          type: 'question',
          title: '仅批准本地模拟实验',
          message: '这次操作只向本机假平台发出请求，不收费、不生成视频。',
          detail: `${ch.review.prompt}\n\n数量：${ch.review.quantity} 条；时长：${ch.review.durationSeconds} 秒；比例：${ch.review.aspectRatio}\n模拟报价：${ch.quote.amount.currency} ${ch.quote.amount.atoms.slice(0, -2)}.${ch.quote.amount.atoms.slice(-2)}（真实费用 0 元）\n回执丢失实验：${p.ackLoss === true ? '开启' : '关闭'}\n批准仅绑定当前快照。`,
          buttons: ['取消', '批准本地模拟'],
          defaultId: 0,
          cancelId: 0,
          noLink: true,
        });
        if (decision.response !== 1) return { cancelled: true };
        return await call('approvedDemo', {
          projectId: p.projectId,
          batchId: p.batchId,
          ackLoss: p.ackLoss === true,
          nonce: ch.nonce,
          snapshotHash: ch.snapshotHash,
          proof: signProof(approvalKey, ch.nonce, ch.snapshotHash),
        });
      } finally {
        approvalBusy = false;
      }
    }
    return call(method, p);
  });
  await win.loadFile(path.join(build, 'renderer/index.html'));
  if (process.env.LUMI_BACKGROUND_TEST !== '1') win.show();
  app.on('second-instance', showWindow);
  app.on('activate', showWindow);
  if (packaged && !backgroundTest) void updater.check();
}
app.on('before-quit', (event) => {
  if (closing || !worker) return;
  event.preventDefault();
  if (quitRequested) return;
  quitRequested = true;
  void shutdown().then(() => app.quit());
});
app.on('window-all-closed', () => app.quit());
start().catch((e) => {
  console.error('LUMI_STARTUP_FAILED', e);
  if (worker) worker.kill();
  app.exit(1);
});
