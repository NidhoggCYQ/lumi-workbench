import { afterAll, beforeAll, expect, test } from 'vitest';
import { randomUUID } from 'node:crypto';
import { priceVideo, formatFen, VIDEO_MODELS } from '../../packages/providers/src/video/catalog.js';
import {
  arkAdapter,
  wanAdapter,
  WAN_DEFAULT_NEGATIVE_PROMPT,
  VideoSubmitRejected,
  type VideoTaskRequest,
} from '../../packages/providers/src/video/adapters.js';
import { FakeVideoPlatforms } from '../fakes/video-platforms.js';

const key = 'video-key-' + randomUUID();
const platforms = new FakeVideoPlatforms(key, Buffer.from('fake-mp4'));
beforeAll(async () => {
  await platforms.start();
});
afterAll(async () => {
  await platforms.close();
});

const request: VideoTaskRequest = {
  upstreamModel: 'model-x',
  prompt: '咕嘎和筋肉狗清扫落叶',
  resolution: '720p',
  ratio: '9:16',
  durationSeconds: 12,
  referenceImages: [{ mime: 'image/png', base64: 'aGVsbG8=' }],
};

test('price table reproduces the official Ark example and Beijing Wan rates', () => {
  // Ark docs: Seedance 2.0, 720p, 5 s, no input video ≈ ¥4.97.
  expect(formatFen(priceVideo({ modelId: 'seedance-2.0', resolution: '720p', durationSeconds: 5 }).amountFen)).toBe('¥4.97');
  for (const [resolution, amount] of [
    ['480p', 450],
    ['720p', 900],
    ['1080p', 1800],
  ] as const) {
    expect(priceVideo({ modelId: 'wan-3.0', resolution, durationSeconds: 15 }).amountFen).toBe(amount);
    expect(priceVideo({ modelId: 'happywan', resolution, durationSeconds: 15 }).amountFen).toBe(amount);
  }
  expect(priceVideo({ modelId: 'happywan', resolution: '480p', durationSeconds: 45 }).amountFen).toBe(1350);
  expect(() => priceVideo({ modelId: 'happywan', resolution: '480p', durationSeconds: 46 })).toThrow('VIDEO_DURATION_OUT_OF_RANGE');
  expect(() => priceVideo({ modelId: 'wan-3.0', resolution: '480p', durationSeconds: 15 }, { 'wan-3.0': { '480p': null } })).toThrow(
    'VIDEO_PRICE_MISSING',
  );
  expect(() => priceVideo({ modelId: 'seedance-2.5-flash', resolution: '1080p', durationSeconds: 5 })).toThrow(
    'VIDEO_RESOLUTION_UNSUPPORTED',
  );
  expect(() => priceVideo({ modelId: 'seedance-2.0', resolution: '720p', durationSeconds: 20 })).toThrow('VIDEO_DURATION_OUT_OF_RANGE');
  expect(() => priceVideo({ modelId: 'nope', resolution: '720p', durationSeconds: 5 })).toThrow('VIDEO_MODEL_UNKNOWN');
  for (const modelId of ['seedance-2.0-fast', 'seedance-2.0-mini', 'wan-3.0-prime', 'happywan-prime']) {
    expect(() => priceVideo({ modelId, resolution: '720p', durationSeconds: 5 })).toThrow('VIDEO_MODEL_UNKNOWN');
  }
  expect(VIDEO_MODELS.map((m) => m.id)).toEqual(['seedance-2.0', 'seedance-2.5', 'seedance-2.5-flash', 'wan-3.0', 'happywan']);
});

test('Ark adapter sends the documented body, polls to success and returns usage tokens', async () => {
  const ark = arkAdapter();
  const endpoint = { baseUrl: platforms.origin + '/ark/api/v3', apiKey: key };
  const { taskId } = await ark.create(endpoint, request);
  const sent = platforms.creates.at(-1)!;
  expect(sent.headers.authorization).toBe('Bearer ' + key);
  expect(sent.body).toEqual({
    model: 'model-x',
    content: [
      { type: 'text', text: '咕嘎和筋肉狗清扫落叶' },
      { type: 'image_url', image_url: { url: 'data:image/png;base64,aGVsbG8=' }, role: 'reference_image' },
    ],
    resolution: '720p',
    ratio: '9:16',
    duration: 12,
    generate_audio: true,
    watermark: false,
  });
  expect(await ark.query(endpoint, taskId)).toEqual({ state: 'running' });
  const done = await ark.query(endpoint, taskId);
  expect(done.state).toBe('succeeded');
  expect(done.videoUrl).toContain('/video/');
  expect(done.usage).toEqual({ tokens: 108000 });
  expect(await ark.query(endpoint, 'cgt-missing')).toMatchObject({ state: 'unknown' });
});

test('Wan adapter uses async header, uppercase resolution, exact prompt, and reports billed seconds', async () => {
  const wan = wanAdapter();
  const endpoint = { baseUrl: platforms.origin + '/wan/api/v1', apiKey: key };
  const { taskId } = await wan.create(endpoint, { ...request, upstreamModel: 'wan3.0-video', resolution: '480p', durationSeconds: 15 });
  const sent = platforms.creates.at(-1)!;
  expect(sent.headers['x-dashscope-async']).toBe('enable');
  expect(sent.body).toEqual({
    model: 'wan3.0-video',
    input: {
      prompt: '咕嘎和筋肉狗清扫落叶',
      negative_prompt: WAN_DEFAULT_NEGATIVE_PROMPT,
      media: [{ type: 'reference_image', url: 'data:image/png;base64,aGVsbG8=' }],
    },
    parameters: { resolution: '480P', ratio: '9:16', duration: 15, audio: true, prompt_extend: false, watermark: false },
  });
  expect(WAN_DEFAULT_NEGATIVE_PROMPT).not.toContain('2D');
  expect((await wan.query(endpoint, taskId)).state).toBe('running');
  const done = await wan.query(endpoint, taskId);
  expect(done).toMatchObject({ state: 'succeeded', usage: { seconds: 15, servedModel: 'wan3.0-video' } });
});

test('HappyWan adapter omits legacy negative_prompt/prompt_extend and sends reference_task_type auto', async () => {
  const wan = wanAdapter();
  const endpoint = { baseUrl: platforms.origin + '/wan/api/v1', apiKey: key };
  const { taskId } = await wan.create(endpoint, { ...request, upstreamModel: 'happywan', resolution: '480p', durationSeconds: 40 });
  const sent = platforms.creates.at(-1)!;
  expect(sent.headers['x-dashscope-async']).toBe('enable');
  expect(sent.body).toEqual({
    model: 'happywan',
    input: {
      prompt: '咕嘎和筋肉狗清扫落叶',
      media: [{ type: 'reference_image', url: 'data:image/png;base64,aGVsbG8=' }],
    },
    parameters: { reference_task_type: 'auto', resolution: '480P', ratio: '9:16', duration: 40, audio: true, watermark: false },
  });
  expect((await wan.query(endpoint, taskId)).state).toBe('running');
  const done = await wan.query(endpoint, taskId);
  expect(done).toMatchObject({ state: 'succeeded', usage: { seconds: 40, servedModel: 'happywan' } });
});

test('only a documented 4xx rejection counts as "not created"; 5xx and dropped connections stay unknown', async () => {
  const endpoint = { baseUrl: platforms.origin + '/ark/api/v3', apiKey: key };
  const ark = arkAdapter();
  platforms.mode = 'reject401';
  await expect(ark.create(endpoint, request)).rejects.toBeInstanceOf(VideoSubmitRejected);
  await expect(wanAdapter().create({ baseUrl: platforms.origin + '/wan/api/v1', apiKey: key }, request)).rejects.toBeInstanceOf(
    VideoSubmitRejected,
  );
  platforms.mode = 'server500';
  const serverError = await ark.create(endpoint, request).catch((e) => e);
  expect(serverError).not.toBeInstanceOf(VideoSubmitRejected);
  expect(serverError.message).toBe('VIDEO_SUBMIT_HTTP_500');
  platforms.mode = 'drop';
  const before = platforms.tasks.size;
  const dropped = await ark.create(endpoint, request).catch((e) => e);
  expect(dropped).not.toBeInstanceOf(VideoSubmitRejected);
  // The platform did create the task even though we never saw the id: exactly why this must stay UNKNOWN.
  expect(platforms.tasks.size).toBe(before + 1);
  platforms.mode = 'ok';
});
