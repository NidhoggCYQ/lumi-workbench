import { createHash } from 'node:crypto';
import { cpSync, existsSync, lstatSync, mkdirSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { buildRoot, cacheRoot, root, settings } from './paths.mjs';
import { bundleMediaWorker } from './bundle-media-worker.mjs';

const json = (file) => JSON.parse(readFileSync(file, 'utf8'));
const digest = (file) => createHash('sha256').update(readFileSync(file)).digest('hex');
const version = json(path.join(root, 'package.json')).version;
const omit = new Set(['node_modules', 'tests', 'test', '__tests__', '.git', '.local', '.github', 'coverage', 'fixtures']);

function copy(from, to) {
  mkdirSync(path.dirname(to), { recursive: true });
  cpSync(from, to, {
    recursive: true,
    filter: (file) => file === from || (!omit.has(path.basename(file)) && !file.endsWith('.map') && !lstatSync(file).isSymbolicLink()),
  });
}

function packageFolder(name, importer) {
  const require = createRequire(path.join(importer, '__lumi_resolve.cjs'));
  for (const directory of require.resolve.paths(name) ?? []) {
    const target = path.join(directory, name, 'package.json');
    if (existsSync(target)) return path.dirname(realpathSync(target));
  }
  return undefined;
}

function collectPackages(source, dest, roots, inventory) {
  const installed = new Map();
  function add(name, importer, output, optional = false) {
    const from = packageFolder(name, importer);
    if (!from) {
      if (optional) return;
      throw new Error('RELEASE_DEPENDENCY_MISSING: ' + name);
    }
    let target = path.join(dest, 'node_modules', name);
    if (installed.has(target) && installed.get(target) !== from) target = path.join(output, 'node_modules', name);
    const current = installed.get(target);
    if (current === from) return;
    if (current) throw new Error('RELEASE_DEPENDENCY_CONFLICT: ' + name);
    installed.set(target, from);
    copy(from, target);
    const packageFile = path.join(from, 'package.json');
    const entry = json(packageFile);
    inventory.set(entry.name + '@' + entry.version, {
      name: entry.name,
      version: entry.version,
      license: entry.license ?? 'UNDECLARED',
      packageMetadataSha256: digest(packageFile),
    });
    for (const dependency of Object.keys(entry.dependencies ?? {})) {
      add(dependency, from, target, dependency in (entry.optionalDependencies ?? {}));
    }
    for (const dependency of Object.keys(entry.optionalDependencies ?? {})) add(dependency, from, target, true);
    for (const dependency of Object.keys(entry.peerDependencies ?? {})) {
      add(dependency, from, target, entry.peerDependenciesMeta?.[dependency]?.optional === true);
    }
  }
  for (const name of roots) add(name, source, dest);
}

const packageName = (id) => (id.startsWith('@') ? id.split('/').slice(0, 2).join('/') : id.split('/')[0]);

export async function stageRelease(staging, config) {
  const dir = path.join(staging, 'app');
  const runtime = path.join(staging, 'lumi');
  mkdirSync(dir, { recursive: true });
  mkdirSync(runtime, { recursive: true });
  const appPackage = { name: 'lumi-workbench', productName: '噜咪工作台', version, main: 'main.cjs', private: true };
  writeFileSync(path.join(dir, 'package.json'), JSON.stringify(appPackage, null, 2));
  writeFileSync(path.join(runtime, 'package.json'), JSON.stringify(appPackage, null, 2));
  copy(path.join(buildRoot, 'main.cjs'), path.join(dir, 'main.cjs'));
  for (const output of ['db-worker.cjs', 'workflow.cjs', 'preload.cjs', 'qc-preload.cjs', 'renderer', 'canvas', 'qc']) {
    copy(path.join(buildRoot, output), path.join(runtime, 'build', output));
  }
  for (const rel of ['resources/materials', 'resources/rules', 'build/materials-manifest.json', 'integrations/mcp/lumi-mcp.mjs']) {
    copy(path.join(root, rel), path.join(runtime, rel));
  }
  for (const name of [
    'approved-plugins.json',
    'business-tools.mjs',
    'host-server.mjs',
    'mock-model.mjs',
    'model-router.mjs',
    'profile.cordis.yml',
    'restricted-entry.mjs',
    'runtime.mjs',
    'sample-plan.mjs',
    'tools.json',
  ]) {
    const rel = path.join('integrations', 'agent', 'dsh', name);
    copy(path.join(root, rel), path.join(runtime, rel));
  }
  writeFileSync(path.join(runtime, 'build', 'release-config.json'), JSON.stringify(config, null, 2));
  copy(settings.node, path.join(runtime, 'runtimes', 'node.exe'));
  const nodeLicense = path.join(path.dirname(settings.node), 'LICENSE');
  copy(nodeLicense, path.join(runtime, 'licenses', 'Node-LICENSE'));
  for (const [source, target] of [
    ['LICENSE', 'BeatDesign-LICENSE'],
    ['public/model-icons/NOTICE.md', 'BeatDesign-model-icons-NOTICE.md'],
    ['third_party/openreel/LICENSE', 'OpenReel-LICENSE'],
    ['third_party/mediabunny/LICENSE', 'Mediabunny-LICENSE'],
  ])
    copy(path.join(root, 'vendor', 'beatdesign', source), path.join(runtime, 'licenses', target));
  for (const [name, license] of [
    ['xlsx', 'SheetJS-LICENSE'],
    ['uplot', 'uPlot-LICENSE'],
  ]) {
    const location = packageFolder(name, root);
    if (!location) throw new Error('RELEASE_DEPENDENCY_MISSING: ' + name);
    copy(path.join(location, 'LICENSE'), path.join(runtime, 'licenses', license));
  }

  const inventory = new Map();
  collectPackages(root, runtime, ['better-sqlite3', 'electron-updater'], inventory);
  const dsh = path.join(cacheRoot, 'dsh-runtime');
  const dshTarget = path.join(runtime, 'dsh-runtime');
  const dshPackage = json(path.join(dsh, 'package.json'));
  mkdirSync(dshTarget, { recursive: true });
  writeFileSync(path.join(dshTarget, 'package.json'), JSON.stringify(dshPackage, null, 2));
  collectPackages(dsh, dshTarget, Object.keys(dshPackage.dependencies), inventory);

  const media = path.join(cacheRoot, 'beatdesign-work');
  const mediaTarget = path.join(runtime, 'beatdesign-work');
  const mediaScripts = path.join(mediaTarget, 'scripts');
  mkdirSync(mediaScripts, { recursive: true });
  writeFileSync(path.join(mediaTarget, 'package.json'), JSON.stringify({ type: 'module' }));
  const { metafile } = await bundleMediaWorker(media, path.join(mediaScripts, 'lumi-media-worker.mjs'));
  for (const name of ['lumi-media-offline.mjs', 'lumi-schema.sql']) copy(path.join(media, 'scripts', name), path.join(mediaScripts, name));
  const dependencies = Object.values(metafile.outputs)
    .flatMap(({ imports }) => imports)
    .filter(({ external, path: id }) => external && !id.startsWith('node:') && packageFolder(packageName(id), media))
    .map(({ path: id }) => packageName(id));
  collectPackages(media, mediaTarget, [...new Set(['mediabunny', ...dependencies])], inventory);

  const inventoryFile = path.join(staging, 'runtime-dependency-inventory.json');
  writeFileSync(
    inventoryFile,
    JSON.stringify(
      {
        version,
        components: [...inventory.values()].sort((a, b) => a.name.localeCompare(b.name) || a.version.localeCompare(b.version)),
      },
      null,
      2,
    ),
  );
  return { dir, runtime, inventoryFile };
}
