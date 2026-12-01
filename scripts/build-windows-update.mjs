import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const versionFile = 'resources/lumi/package.json';
const executable = '噜咪工作台.exe';
const uninstaller = 'Uninstall 噜咪工作台.exe';
const project = fileURLToPath(new URL('..', import.meta.url));
const [baseArg, nextArg, outputArg, repairFlag, repairFile] = process.argv.slice(2);
if (
  process.platform !== 'win32' ||
  !baseArg ||
  !nextArg ||
  !outputArg ||
  (repairFlag && (repairFlag !== '--repair-uninstaller' || !repairFile)) ||
  process.argv.length > 7
) {
  throw new Error('Usage: node scripts/build-windows-update.mjs <old unpacked> <new unpacked> <output.exe> [--repair-uninstaller <exe>]');
}

function buildIdentity(dir) {
  const info = JSON.parse(readFileSync(path.join(dir, versionFile), 'utf8'));
  if (info.name !== 'lumi-workbench' || !/^\d+\.\d+\.\d+(?:-[a-z0-9.]+)?$/i.test(info.version) || !existsSync(path.join(dir, executable))) {
    throw new Error('Expected an unpacked Windows build of Lumi Workbench');
  }
  return info.version;
}

function catalog(root, dir = root, entries = new Map()) {
  for (const item of readdirSync(dir, { withFileTypes: true })) {
    const source = path.join(dir, item.name);
    if (item.isDirectory()) catalog(root, source, entries);
    else if (item.isFile()) entries.set(path.relative(root, source).split(path.sep).join('/'), source);
    else throw new Error('Packaged builds must contain regular files and directories: ' + source);
  }
  return entries;
}

function digest(file) {
  return file === undefined ? null : createHash('sha256').update(readFileSync(file)).digest('hex');
}

function run(file, args, env = process.env) {
  const result = spawnSync(file, args, { env, stdio: 'inherit', windowsHide: true });
  if (result.status !== 0) throw result.error ?? new Error(path.basename(file) + ' exited ' + result.status);
}

const base = path.resolve(baseArg);
const next = path.resolve(nextArg);
const output = path.resolve(outputArg);
const repair = !!repairFile;
if (!output.toLowerCase().endsWith('.exe') || existsSync(output)) throw new Error('Use a new .exe path for the update artifact');
const from = buildIdentity(base);
const to = buildIdentity(next);
if (from === to && !repair) throw new Error('The target build needs a new version');
const newFiles = catalog(next);
const oldFiles = repair ? new Map() : catalog(base);
if (repair) {
  for (const file of newFiles.keys()) {
    const installed = path.join(base, file);
    if (existsSync(installed)) oldFiles.set(file, installed);
  }
  newFiles.set(uninstaller, path.resolve(repairFile));
  if (existsSync(path.join(base, uninstaller))) oldFiles.set(uninstaller, path.join(base, uninstaller));
}
const paths = [...new Set([...oldFiles.keys(), ...newFiles.keys()])].sort();
const changes = [];
for (const file of paths) {
  const old = oldFiles.get(file);
  const updated = newFiles.get(file);
  if (old === updated) continue;
  const before = digest(old);
  const after = digest(updated);
  if (before !== after) changes.push({ file, before, after });
}
// Write the reported application version after the other application files.
const versionChange = changes.findIndex(({ file }) => file === versionFile);
if (versionChange >= 0) changes.push(changes.splice(versionChange, 1)[0]);
if (!repair && versionChange < 0) throw new Error('The application version file was not updated');

const windows = process.env.SystemRoot ?? 'C:/Windows';
const framework = path.join(windows, 'Microsoft.NET/Framework64/v4.0.30319');
const powershell = path.join(windows, 'System32/WindowsPowerShell/v1.0/powershell.exe');
const stage = mkdtempSync(path.join(process.env.LUMI_UPDATE_BUILD_TEMP ?? tmpdir(), 'lumi-update-'));
try {
  const payload = path.join(stage, 'payload');
  mkdirSync(payload);
  writeFileSync(path.join(payload, 'manifest.json'), JSON.stringify({ from, to, repair, changes }), 'utf8');
  for (const [index, item] of changes.entries()) {
    if (item.after !== null) copyFileSync(newFiles.get(item.file), path.join(payload, 'slot-' + index));
  }
  const zip = path.join(stage, 'update.zip');
  run(
    powershell,
    [
      '-NoProfile',
      '-NonInteractive',
      '-Command',
      "$ErrorActionPreference='Stop'; Add-Type -AssemblyName System.IO.Compression.FileSystem; [IO.Compression.ZipFile]::CreateFromDirectory($env:LUMI_PATCH_PAYLOAD, $env:LUMI_PATCH_ZIP)",
    ],
    { ...process.env, LUMI_PATCH_PAYLOAD: payload, LUMI_PATCH_ZIP: zip },
  );
  const candidate = path.join(stage, 'update.exe');
  run(path.join(framework, 'csc.exe'), [
    '/nologo',
    '/utf8output',
    '/codepage:65001',
    '/target:winexe',
    '/optimize+',
    '/reference:System.Web.Extensions.dll',
    '/reference:System.IO.Compression.dll',
    '/reference:System.Windows.Forms.dll',
    '/win32icon:' + path.join(project, 'resources/branding/lumi-app.ico'),
    '/resource:' + zip + ',LumiUpdate',
    '/out:' + candidate,
    path.join(project, 'tools/windows/IncrementalUpdate.cs'),
  ]);
  copyFileSync(candidate, output);
  console.log(JSON.stringify({ output, bytes: statSync(output).size, from, to, files: changes.map(({ file }) => file) }, null, 2));
} finally {
  rmSync(stage, { recursive: true, force: true });
}
