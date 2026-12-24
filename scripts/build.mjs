import { build } from 'esbuild';
import { readFileSync, existsSync, copyFileSync, mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { root, buildRoot } from './paths.mjs';
import { roleAssets } from '../packages/contracts/src/project-library.ts';
// Optional local reference stills. The repository and ordinary builds contain no private images or campaign metrics.
function localFishingReference() {
  const file = process.env.LUMI_FISH_LOCAL;
  if (!file) return null;
  const data = JSON.parse(readFileSync(file, 'utf8'));
  const frames = {};
  const stats = {};
  for (const [id, url] of Object.entries(data.frames ?? {})) {
    if (
      (/^F0[1-8]-[0-9.]+$/.test(id) || id === 'W06-1' || id === 'W06-16') &&
      typeof url === 'string' &&
      url.length < 250000 &&
      /^data:image\/jpeg;base64,[A-Za-z0-9+/]+=*$/.test(url)
    )
      frames[id] = url;
  }
  for (const id of ['fish-launch', 'fish-miracle', 'fish-weigh', 'fish-plug', 'fish-hard', 'fish-test', 'fish-school', 'fish-deal']) {
    const item = data.stats?.[id];
    if (Number.isSafeInteger(item?.plays) && item.plays > 0 && Number.isSafeInteger(item.likes) && item.likes >= 0)
      stats[id] = { plays: item.plays, likes: item.likes };
  }
  return { frames, stats };
}
const base = {
  bundle: true,
  platform: 'node',
  target: 'node24',
  format: 'cjs',
  sourcemap: true,
  external: ['better-sqlite3', 'electron'],
  logLevel: 'warning',
};
for (const [input, output] of [
  ['services/workflow/src/db/worker.ts', 'db-worker.cjs'],
  ['tests/crash/child.ts', 'crash-child.cjs'],
  ['services/workflow/src/server.ts', 'workflow.cjs'],
  ['apps/desktop/src/main/main.ts', 'main.cjs'],
  ['apps/desktop/src/main/preload.ts', 'preload.cjs'],
]) {
  if (existsSync(path.join(root, input)))
    await build({ ...base, entryPoints: [path.join(root, input)], outfile: path.join(buildRoot, output) });
}
if (existsSync(path.join(root, 'apps/desktop/src/renderer/main.tsx'))) {
  const renderer = path.join(buildRoot, 'renderer');
  mkdirSync(renderer, { recursive: true });
  await build({
    bundle: true,
    platform: 'browser',
    external: ['branding/fishing-library.png'],
    target: 'chrome140',
    format: 'esm',
    jsx: 'automatic',
    sourcemap: true,
    entryPoints: [path.join(root, 'apps/desktop/src/renderer/main.tsx')],
    outfile: path.join(renderer, 'main.js'),
    define: { 'process.env.NODE_ENV': '"development"', __LUMI_FISH_LOCAL__: JSON.stringify(localFishingReference()) },
  });
  copyFileSync(path.join(root, 'apps/desktop/src/renderer/index.html'), path.join(renderer, 'index.html'));
  const branding = path.join(renderer, 'branding');
  mkdirSync(branding, { recursive: true });
  for (const file of ['lumi-app.png', 'lumi-app.ico', 'fishing-library.png']) {
    copyFileSync(path.join(root, 'resources/branding', file), path.join(branding, file));
  }
  const materials = path.join(renderer, 'materials');
  mkdirSync(materials, { recursive: true });
  for (const role of roleAssets) {
    copyFileSync(path.join(root, 'resources/materials', role.file), path.join(materials, role.preview));
  }
}
const qc = path.join(buildRoot, 'qc');
mkdirSync(qc, { recursive: true });
await build({ ...base, entryPoints: [path.join(root, 'apps/desktop/src/qc/preload.ts')], outfile: path.join(buildRoot, 'qc-preload.cjs') });
await build({
  bundle: true,
  platform: 'browser',
  target: 'chrome140',
  format: 'esm',
  sourcemap: true,
  entryPoints: [path.join(root, 'apps/desktop/src/qc/scan.ts')],
  outfile: path.join(qc, 'qc.js'),
});
copyFileSync(path.join(root, 'apps/desktop/src/qc/qc.html'), path.join(qc, 'index.html'));
writeFileSync(
  path.join(buildRoot, 'build-info.json'),
  JSON.stringify({ kind: 'M0-development', createdAt: new Date().toISOString(), node: process.version, production: false }, null, 2),
);
console.log('Development build:', buildRoot);

await import('./build-canvas.mjs');
