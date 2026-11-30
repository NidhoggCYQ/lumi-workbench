import {readFileSync} from 'node:fs';
import path from 'node:path';
import {root} from './paths.mjs';
const lock=JSON.parse(readFileSync(path.join(root,'build/compatibility-lock.json'),'utf8'));
if(!lock.productionReady){console.error('RELEASE_BLOCKED: production integrations, native trust and Windows closure require recorded acceptance. Required checks: '+lock.requiredReleaseChecks.join(', '));process.exit(2);}
throw new Error('RELEASE_PIPELINE_NOT_IMPLEMENTED');
