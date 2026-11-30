import { randomUUID } from 'node:crypto';
import { writeFile } from 'node:fs/promises';
import path from 'node:path';
import { expect, test } from 'vitest';
import { videoMediaRequest } from '../../apps/desktop/src/main/media-protocol.js';
import { detectCuts, grayscaleHistogram } from '../../apps/desktop/src/qc/cuts.js';
import { fixture } from '../helpers.js';

test('detects a persistent black-to-white cut and ignores a brief flash', () => {
  const dark = grayscaleHistogram(new Uint8ClampedArray(64 * 64 * 4));
  const light = grayscaleHistogram(new Uint8ClampedArray(64 * 64 * 4).fill(255));
  const frames = (colors: Uint32Array[]) => colors.map((histogram, i) => ({ second: i / 4, histogram }));
  expect(detectCuts(frames([dark, dark, dark, dark, light, light, light, light]), 4096)).toEqual([1]);
  expect(detectCuts(frames([dark, dark, dark, dark, light, dark, dark, dark]), 4096)).toEqual([]);
});

test('media protocol serves byte ranges for saved ledger jobs only', async () => {
  const id = randomUUID();
  const filePath = path.join(fixture().dir, 'test.mp4');
  await writeFile(filePath, '0123456789');
  const request = videoMediaRequest(async (jobId) => ({
    state: jobId === id ? 'SAVED' : 'RUNNING',
    filePath,
    bytes: 10,
  }));
  const url = 'lumi-media://job/' + id;
  const partial = await request(new Request(url, { headers: { Range: 'bytes=2-5' } }));
  expect(partial.status).toBe(206);
  expect(partial.headers.get('content-range')).toBe('bytes 2-5/10');
  expect(await partial.text()).toBe('2345');
  expect((await request(new Request(url, { headers: { Range: 'bytes=10-' } }))).status).toBe(416);
  expect((await request(new Request('lumi-media://job/' + randomUUID()))).status).toBe(404);
  expect((await request(new Request('lumi-media://job/E%3A%2Fprivate.mp4'))).status).toBe(404);
});
