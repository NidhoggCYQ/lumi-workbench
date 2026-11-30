import {defineConfig} from 'vitest/config';
import path from 'node:path';
import {readFileSync} from 'node:fs';
const config=JSON.parse(readFileSync(new URL('./.local/dev-paths.json',import.meta.url),'utf8'));
export default defineConfig({cacheDir:path.join(config.cacheRoot,'vitest-cache'),test:{include:['tests/cards/*.test.ts'],testTimeout:20000,hookTimeout:20000,maxWorkers:1,fileParallelism:false,passWithNoTests:false}});
