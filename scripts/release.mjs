import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { cpSync, existsSync, mkdtempSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { cacheRoot, evidenceRoot, root } from './paths.mjs';

const read = (file) => JSON.parse(readFileSync(file, 'utf8'));
const appId = 'com.lumi.workbench.v1';
const [mode, option, base] = process.argv.slice(2);
const candidate = mode === '--candidate' || mode === '--stage-only';
const incremental = mode === '--candidate' && option === '--update-from' && Boolean(base);
if (process.argv.length > (incremental ? 5 : mode ? 3 : 2) || (mode && !candidate)) throw new Error('RELEASE_MODE_INVALID');
if (incremental && !existsSync(path.join(path.resolve(base), 'resources/lumi/package.json'))) {
  throw new Error('An unpacked base version is required for the incremental update.');
}

const lock = read(path.join(root, 'build', 'compatibility-lock.json'));
const inventory = read(path.join(root, 'build', 'dependency-inventory.json'));
const config = read(path.join(root, 'build', 'release-config.json'));
const validFeed =
  config.provider === 'github' &&
  typeof config.owner === 'string' &&
  typeof config.repo === 'string' &&
  /^[A-Za-z0-9-]+$/.test(config.owner) &&
  /^[A-Za-z0-9._-]+$/.test(config.repo);
const acceptanceFile = path.join(evidenceRoot, 'release-acceptance.json');
const acceptance = existsSync(acceptanceFile) ? read(acceptanceFile) : null;
const missingChecks = lock.requiredReleaseChecks.filter((check) => acceptance?.checks?.[check] !== true);
const blockers = [
  !lock.productionReady && '兼容性门槛未签核',
  !validFeed && '公开更新仓库待配置',
  inventory.releaseLicenseApproval !== 'APPROVED' && '发行依赖许可待审查',
  ...missingChecks,
].filter(Boolean);
if (!candidate && blockers.length) {
  console.error('RELEASE_BLOCKED: ' + blockers.join('、'));
  process.exit(2);
}

const staging = mkdtempSync(path.join(cacheRoot, 'release-'));
const { stageRelease } = await import('./stage-release.mjs');
const { dir, runtime, inventoryFile } = await stageRelease(staging, config);
const hash = createHash('sha256').update(readFileSync(inventoryFile)).digest('hex');
if (!candidate && acceptance?.dependencyInventorySha256 !== hash) {
  console.error('RELEASE_BLOCKED: 当前发行依赖清单与验收记录不一致。');
  process.exit(2);
}
console.log('Runtime dependency inventory:', inventoryFile);
if (mode !== '--stage-only') {
  const { Arch, Platform, build } = await import('electron-builder');
  const electronVersion = lock.dependencies.electron;
  const target = incremental ? 'dir' : 'nsis';
  const out = path.join(staging, target);
  await build({
    projectDir: dir,
    targets: Platform.WINDOWS.createTarget([target], Arch.x64),
    publish: 'never',
    config: {
      appId,
      productName: '噜咪工作台',
      artifactName: candidate ? 'Lumi-Workbench-${version}-candidate-${arch}.${ext}' : 'Lumi-Workbench-${version}-${arch}.${ext}',
      asar: true,
      directories: { app: dir, output: out },
      electronVersion,
      electronDist: path.join(cacheRoot, 'runtimes', 'electron-' + electronVersion),
      npmRebuild: false,
      files: ['package.json', 'main.cjs'],
      afterPack: ({ appOutDir }) => {
        // stageRelease already allowlists the runtime. Copy it without electron-builder's node_modules filter.
        cpSync(runtime, path.join(appOutDir, 'resources', 'lumi'), { recursive: true });
      },
      win: { target: [target], icon: path.join(root, 'resources/branding/lumi-app.ico') },
      nsis: {
        oneClick: false,
        perMachine: false,
        allowToChangeInstallationDirectory: true,
        createDesktopShortcut: 'always',
        deleteAppDataOnUninstall: false,
      },
      ...(validFeed ? { publish: [{ provider: 'github', owner: config.owner, repo: config.repo, channel: config.channel }] } : {}),
    },
  });
  if (incremental) {
    const { version } = read(path.join(dir, 'package.json'));
    const patch = path.join(staging, 'Lumi-Workbench-' + version + '-incremental-x64.exe');
    const result = spawnSync(
      process.execPath,
      [path.join(root, 'scripts/build-windows-update.mjs'), path.resolve(base), path.join(out, 'win-unpacked'), patch],
      { stdio: 'inherit', windowsHide: true },
    );
    if (result.status !== 0) throw result.error ?? new Error('Incremental package failed');
  } else {
    console.log('Windows installer artifacts:', out);
  }
}
