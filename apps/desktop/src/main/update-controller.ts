import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { setTimeout as wait } from 'node:timers/promises';

type Updater = {
  logger: null;
  autoDownload: boolean;
  autoInstallOnAppQuit: boolean;
  setFeedURL: (config: object) => void;
  on: (event: string, callback: (info: { version: string }) => void) => void;
  checkForUpdates: () => Promise<unknown>;
  downloadUpdate: () => Promise<unknown>;
  quitAndInstall: (silent: boolean, restart: boolean) => void;
};
type UpdateState = {
  state: 'UNAVAILABLE' | 'IDLE' | 'CHECKING' | 'CURRENT' | 'AVAILABLE' | 'DOWNLOADING' | 'DRAINING' | 'INSTALLING' | 'FAILED';
  version?: string;
  active?: number;
};
type Call = (method: string, payload?: unknown) => Promise<any>;

export function desktopUpdater(source: string, enabled: boolean, call: Call, shutdown: () => Promise<void>) {
  let updater: Updater | undefined;
  let state: UpdateState = { state: 'UNAVAILABLE' };
  let version = '';
  let applying = false;
  let cancelled = false;
  if (enabled) {
    try {
      const config = JSON.parse(readFileSync(path.join(source, 'build', 'release-config.json'), 'utf8'));
      if (
        config.provider === 'github' &&
        typeof config.owner === 'string' &&
        typeof config.repo === 'string' &&
        /^[A-Za-z0-9-]+$/.test(config.owner) &&
        /^[A-Za-z0-9._-]+$/.test(config.repo)
      ) {
        const runtimeRequire = createRequire(path.join(source, 'package.json'));
        const selected: Updater = runtimeRequire('electron-updater').autoUpdater;
        selected.logger = null;
        selected.autoDownload = false;
        selected.autoInstallOnAppQuit = false;
        selected.setFeedURL({ provider: 'github', owner: config.owner, repo: config.repo, channel: config.channel });
        selected.on('error', () => {
          if (!applying) state = version ? { state: 'AVAILABLE', version } : { state: 'FAILED' };
        });
        selected.on('update-available', (info) => {
          version = info.version;
          state = { state: 'AVAILABLE', version };
        });
        selected.on('update-not-available', () => {
          version = '';
          state = { state: 'CURRENT' };
        });
        updater = selected;
        state = { state: 'IDLE' };
      }
    } catch {
      state = { state: 'FAILED' };
    }
  }

  async function check() {
    if (!updater || applying || state.state === 'CHECKING') return state;
    state = { state: 'CHECKING' };
    try {
      await updater.checkForUpdates();
      if (state.state === 'CHECKING') state = { state: 'CURRENT' };
    } catch {
      state = { state: 'FAILED' };
    }
    return state;
  }

  function install() {
    const selected = updater;
    if (!selected || !version || applying || state.state !== 'AVAILABLE') return state;
    applying = true;
    cancelled = false;
    state = { state: 'DOWNLOADING', version };
    void (async () => {
      let held = false;
      try {
        await selected.downloadUpdate();
        if (cancelled) return;
        await call('softwareUpdateHold', { enabled: true });
        held = true;
        for (;;) {
          const active: number = await call('softwareUpdateActive');
          if (cancelled) return;
          if (active === 0) break;
          state = { state: 'DRAINING', version, active };
          await wait(1500);
        }
        state = { state: 'INSTALLING', version };
        await call('softwareUpdateBackup');
        await shutdown();
        selected.quitAndInstall(false, true);
      } catch {
        state = { state: 'FAILED', version };
      } finally {
        if (held && state.state !== 'INSTALLING') await call('softwareUpdateHold', { enabled: false }).catch(() => undefined);
        if (cancelled) state = { state: 'AVAILABLE', version };
        applying = false;
      }
    })();
    return state;
  }

  return {
    status: () => state,
    check,
    install,
    later: () => {
      if (state.state === 'DOWNLOADING' || state.state === 'DRAINING') cancelled = true;
      return state;
    },
  };
}
