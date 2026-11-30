import { build } from 'esbuild';

export function bundleMediaWorker(work, outfile) {
  return build({
    absWorkingDir: work,
    entryPoints: ['scripts/lumi-media-worker.mts'],
    outfile,
    bundle: true,
    platform: 'node',
    target: 'node24',
    format: 'esm',
    packages: 'external',
    metafile: true,
  });
}
