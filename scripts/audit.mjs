import { readdirSync, readFileSync, statSync, realpathSync, existsSync } from 'node:fs';
import path from 'node:path';
import { root, cacheRoot } from './paths.mjs';
const sourceRoots = ['apps', 'packages', 'services', 'integrations', 'scripts', 'tests'];
const errors = [];
let scanned = 0;
function visit(dir) {
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isSymbolicLink()) continue;
    if (e.isDirectory()) visit(p);
    else if (/\.(ts|tsx|mts|mjs|css|html|json)$/.test(e.name)) {
      scanned++;
      const t = readFileSync(p, 'utf8');
      if (/[ \t]+\r?$/m.test(t)) errors.push('Trailing whitespace: ' + path.relative(root, p));
      if (
        /-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----/.test(t) ||
        /sk-[A-Za-z0-9]{24,}/.test(t) ||
        /gh[pousr]_[A-Za-z0-9]{24,}/.test(t)
      )
        errors.push('Possible secret: ' + path.relative(root, p));
      if (/[A-Z]:[\\/](Users|Desktop)[\\/]/.test(t)) errors.push('Personal absolute path: ' + path.relative(root, p));
    }
  }
}
for (const d of sourceRoots) if (existsSync(path.join(root, d))) visit(path.join(root, d));
if (!realpathSync(path.join(root, 'node_modules')).startsWith(cacheRoot)) errors.push('Dependencies are not in chat cache');
if (errors.length) {
  console.error(errors.join('\n'));
  process.exit(1);
}
console.log('Source audit:', scanned, 'files; no detected secrets/personal paths; cache external');
