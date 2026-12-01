import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { _electron as electron } from '@playwright/test';

type LaunchOptions = NonNullable<Parameters<typeof electron.launch>[0]>;
let windowsChecked = false;

export function launchElectronTest(options: LaunchOptions) {
  if (options.env?.LUMI_BACKGROUND_TEST !== '1') throw new Error('Electron tests require LUMI_BACKGROUND_TEST=1.');
  if (process.platform === 'win32' && !windowsChecked) {
    const whoami = path.join(process.env.SystemRoot ?? 'C:/Windows', 'System32', 'whoami.exe');
    const groups = spawnSync(whoami, ['/groups', '/fo', 'csv', '/nh'], { windowsHide: true, encoding: 'utf8', timeout: 5000 });
    if (groups.status !== 0) throw new Error('Electron test preflight could not check Windows process groups.');
    // The managed workspace account can read the projected runtime, but Electron's
    // Chromium subprocesses cannot launch there. Fail before starting the executable.
    if (/\\CodexSandboxUsers"/i.test(groups.stdout)) {
      throw new Error(
        'Electron test cannot start under the Codex Windows workspace account. Run it with the local test runtime under the Windows user.',
      );
    }
    windowsChecked = true;
  }
  return electron.launch({ ...options, args: ['--noerrdialogs', ...(options.args ?? [])] });
}
