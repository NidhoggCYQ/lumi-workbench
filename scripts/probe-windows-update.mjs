import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { setTimeout } from 'node:timers/promises';

const root = fileURLToPath(new URL('..', import.meta.url));
const work = mkdtempSync(path.join(process.env.LUMI_UPDATE_BUILD_TEMP ?? tmpdir(), 'probe-update-'));
const manifest = 'resources/lumi/package.json';
const exe = '噜咪工作台.exe';
const base = path.join(work, 'base');
const next = path.join(work, 'next');
const fixture = path.join(work, 'installed');
const update = path.join(work, 'update.exe');
const report = path.join(work, 'report.json');
const pending = path.join(fixture, '.lumi-update.pending');

function set(dir, file, content) {
  const name = path.join(dir, file);
  mkdirSync(path.dirname(name), { recursive: true });
  writeFileSync(name, content);
}
const version = (number) => JSON.stringify({ name: 'lumi-workbench', version: '1.0.0-m0.' + number });
const sha = (text) => createHash('sha256').update(text).digest('hex');

function apply(expected) {
  const result = spawnSync(update, ['--quiet', '--test-root', fixture, '--report', report], {
    windowsHide: true,
    encoding: 'utf8',
    timeout: 20000,
  });
  if (result.error) throw result.error;
  assert.equal(result.status, expected, existsSync(report) ? readFileSync(report, 'utf8') : result.stderr);
  return JSON.parse(readFileSync(report, 'utf8'));
}
function read(file) {
  return readFileSync(path.join(fixture, file), 'utf8');
}

const windows = process.env.SystemRoot ?? 'C:/Windows';
const powershell = path.join(windows, 'System32/WindowsPowerShell/v1.0/powershell.exe');
let lock;
try {
  set(base, exe, 'existing shell');
  set(base, 'a.txt', 'old A');
  set(base, 'b.txt', 'old B');
  set(base, 'obsolete.txt', 'remove me');
  set(base, manifest, version(4));
  cpSync(base, next, { recursive: true });
  set(next, 'a.txt', 'new A');
  set(next, 'b.txt', 'new B');
  set(next, 'resources/lumi/新增资料.txt', 'added');
  set(next, manifest, version(5));
  rmSync(path.join(next, 'obsolete.txt'));
  cpSync(base, fixture, { recursive: true });
  set(fixture, 'local-note.txt', 'existing extra');
  const shellTime = statSync(path.join(fixture, exe)).mtimeMs;
  const builder = spawnSync(process.execPath, [path.join(root, 'scripts/build-windows-update.mjs'), base, next, update], {
    encoding: 'utf8',
    windowsHide: true,
    timeout: 40000,
  });
  assert.equal(builder.status, 0, builder.stderr || builder.stdout);
  assert.equal(JSON.parse(builder.stdout).files.length, 5);

  set(fixture, manifest, version(3));
  assert.match(apply(1).error, /m0\.3/);
  assert.equal(read('a.txt'), 'old A');
  set(fixture, manifest, version(4));
  set(fixture, 'b.txt', 'unrecognized content');
  assert.match(apply(1).error, /b\.txt/);
  assert.equal(read('a.txt'), 'old A');
  set(fixture, 'b.txt', 'old B');

  const ready = path.join(work, 'locked');
  lock = spawn(
    powershell,
    [
      '-NoProfile',
      '-NonInteractive',
      '-Command',
      "$file=[IO.File]::Open($env:LUMI_LOCK_FILE,'Open','Read','Read'); try { [IO.File]::WriteAllText($env:LUMI_LOCK_READY,'ready'); Start-Sleep -Seconds 30 } finally { $file.Dispose() }",
    ],
    { windowsHide: true, stdio: 'ignore', env: { ...process.env, LUMI_LOCK_FILE: path.join(fixture, 'b.txt'), LUMI_LOCK_READY: ready } },
  );
  const deadline = Date.now() + 6000;
  while (!existsSync(ready) && Date.now() < deadline) await setTimeout(50);
  assert.ok(existsSync(ready));
  assert.match(apply(1).details, /ApplyUnlocked/);
  assert.equal(read('a.txt'), 'old A');
  assert.equal(read('b.txt'), 'old B');
  assert.equal(read(manifest), version(4));
  assert.equal(existsSync(pending), false);
  lock.kill();
  await new Promise((resolve) => lock.once('exit', resolve));

  set(fixture, 'a.txt', 'new A');
  set(pending, '0.old', 'old A');
  set(pending, 'plan.json', JSON.stringify([{ slot: 0, file: 'a.txt', before: sha('old A'), after: sha('new A') }]));
  assert.deepEqual(apply(0), { version: '1.0.0-m0.5', changed: 5 });
  assert.equal(read('a.txt'), 'new A');
  assert.equal(read('b.txt'), 'new B');
  assert.equal(read('resources/lumi/新增资料.txt'), 'added');
  assert.equal(read('local-note.txt'), 'existing extra');
  assert.equal(existsSync(path.join(fixture, 'obsolete.txt')), false);
  assert.equal(statSync(path.join(fixture, exe)).mtimeMs, shellTime);
  assert.equal(existsSync(pending), false);
  assert.deepEqual(apply(0), { version: '1.0.0-m0.5', changed: 0 });
  console.log(
    'Incremental installer passed: format, version and content checks, Windows file-lock rollback, interrupted-update recovery, exact updates and idempotence.',
  );
} finally {
  if (lock && lock.exitCode === null && lock.signalCode === null) lock.kill();
  rmSync(work, { recursive: true, force: true });
}
