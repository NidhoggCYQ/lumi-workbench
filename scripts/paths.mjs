import { readFileSync, mkdirSync, existsSync, symlinkSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
export const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const settings = JSON.parse(readFileSync(path.join(root, '.local/dev-paths.json'), 'utf8'));
export const cacheRoot = path.resolve(settings.cacheRoot);
if (cacheRoot === root || cacheRoot.startsWith(root + path.sep)) throw new Error('CACHE_MUST_BE_OUTSIDE_SOURCE');
export const buildRoot = path.join(cacheRoot, 'build');
export const evidenceRoot = path.join(cacheRoot, 'evidence');
for (const dir of [buildRoot, evidenceRoot, path.join(cacheRoot, 'profiles'), path.join(cacheRoot, 'temp')])
  mkdirSync(dir, { recursive: true });
if (!existsSync(path.join(cacheRoot, 'node_modules')))
  symlinkSync(path.join(cacheRoot, 'dependencies/node_modules'), path.join(cacheRoot, 'node_modules'), 'junction');
export function devEnv() {
  return {
    ...process.env,
    LUMI_CACHE_ROOT: cacheRoot,
    TEMP: path.join(cacheRoot, 'temp'),
    TMP: path.join(cacheRoot, 'temp'),
    ELECTRON_CACHE: path.join(cacheRoot, 'electron-cache'),
    ELECTRON_BUILDER_CACHE: path.join(cacheRoot, 'builder-cache'),
    PLAYWRIGHT_BROWSERS_PATH: path.join(cacheRoot, 'playwright'),
  };
}
