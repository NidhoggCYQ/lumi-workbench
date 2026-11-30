import './prepare-beatdesign.mjs';
import { spawnSync } from 'node:child_process';
import { copyFileSync, readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import path from 'node:path';
import { root, cacheRoot, buildRoot, evidenceRoot, devEnv } from './paths.mjs';
import { bundleMediaWorker } from './bundle-media-worker.mjs';
const work = path.join(cacheRoot, 'beatdesign-work'),
  node = path.join(cacheRoot, 'runtimes/node-24.22.0/node.exe');
function run(args, env = devEnv()) {
  const p = spawnSync(node, args, { cwd: work, env, encoding: 'utf8', windowsHide: true, timeout: 120000, maxBuffer: 8 * 1024 * 1024 });
  if (p.status !== 0) throw new Error(p.stderr || p.stdout || String(p.error));
  return p.stdout;
}
const ddl = run(['node_modules/drizzle-kit/bin.cjs', 'export', '--dialect=sqlite', '--schema=./src/config/db/schema.sqlite.ts']);
if (!ddl.trim().startsWith('CREATE TABLE')) throw new Error('MEDIA_SCHEMA_EXPORT_INVALID');
writeFileSync(path.join(work, 'scripts/lumi-schema.sql'), ddl);
copyFileSync(path.join(root, 'integrations/canvas/beatdesign/worker.mts'), path.join(work, 'scripts/lumi-media-worker.mts'));
copyFileSync(path.join(root, 'services/workflow/src/db/owner.ts'), path.join(work, 'scripts/lumi-media-owner.ts'));
copyFileSync(path.join(root, 'integrations/canvas/beatdesign/offline-boundary.mjs'), path.join(work, 'scripts/lumi-media-offline.mjs'));
await bundleMediaWorker(work, path.join(work, 'scripts/lumi-media-worker.mjs'));
run(['--import', 'tsx', 'scripts/prepare-paraglide.ts']);
const translated = readFileSync(path.join(work, 'src/paraglide/messages/_index.js'), 'utf8');
if (!translated.includes('appshell_studio_canvas_shapes_imagegeneration')) {
  throw new Error('CANVAS_TRANSLATIONS_MISSING: check the locked Inlang plugin cache before building the canvas.');
}
mkdirSync(path.join(buildRoot, 'canvas'), { recursive: true });
const output = run(['node_modules/vite/bin/vite.js', 'build', '--config', 'vite.lumi.config.ts'], {
  ...devEnv(),
  LUMI_CANVAS_BUILD_DIR: path.join(buildRoot, 'canvas'),
  LUMI_CANVAS_TOKENS: path.join(root, 'packages/ui/src/canvas-tokens.css'),
});
writeFileSync(path.join(evidenceRoot, 'canvas-embed-build.log'), output);
console.log('Actual BeatDesign Canvas component built for isolated embedding.');
