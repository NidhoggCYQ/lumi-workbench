import { readdirSync, readFileSync, writeFileSync, copyFileSync, mkdirSync, existsSync, unlinkSync, lstatSync } from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { root, cacheRoot } from './paths.mjs';
const source = path.join(root, 'vendor/beatdesign'),
  destination = path.join(cacheRoot, 'beatdesign-work');
const manifest = path.join(destination, '.lumi-source-manifest.json');
function owned(relative) {
  const target = path.resolve(destination, relative);
  if (
    !target.startsWith(destination + path.sep) ||
    relative.split(/[\\/]/).some((s) => ['node_modules', '.git', '.output', 'data'].includes(s))
  )
    throw new Error('INVALID_SOURCE_COPY_PATH');
  return target;
}
const files = [];
function visit(directory) {
  for (const e of readdirSync(directory, { withFileTypes: true })) {
    if (e.isSymbolicLink()) throw new Error('SOURCE_LINK_NOT_ALLOWED');
    if (['node_modules', '.git', '.output', 'data'].includes(e.name)) continue;
    const f = path.join(directory, e.name);
    if (e.isDirectory()) visit(f);
    else files.push(path.relative(source, f).split(path.sep).join('/'));
  }
}
visit(source);
files.sort();
mkdirSync(destination, { recursive: true });
const previous = existsSync(manifest) ? JSON.parse(readFileSync(manifest, 'utf8')).files : [];
for (const record of previous) {
  if (!files.includes(record.path)) {
    const target = owned(record.path);
    if (existsSync(target)) {
      if (!lstatSync(target).isFile() || lstatSync(target).isSymbolicLink()) throw new Error('STALE_SOURCE_IS_NOT_REGULAR_FILE');
      unlinkSync(target);
    }
  }
}
const records = files.map((relative) => {
  const from = path.join(source, relative),
    to = owned(relative);
  mkdirSync(path.dirname(to), { recursive: true });
  copyFileSync(from, to);
  return { path: relative, sha256: createHash('sha256').update(readFileSync(to)).digest('hex') };
});
const treeSha256 = createHash('sha256').update(JSON.stringify(records)).digest('hex');
writeFileSync(manifest, JSON.stringify({ schemaVersion: 1, treeSha256, files: records }, null, 2));
console.log('Authoritative BeatDesign source synchronized:', records.length, 'files; tree SHA', treeSha256);
// Upstream db-setup regenerates this ignored file from the checked-in template.
// Regenerate on every source sync so old cache cannot select a stale schema.
copyFileSync(path.join(destination, 'src/config/db/schema.sqlite.ts'), path.join(destination, 'src/config/db/schema.ts'));
