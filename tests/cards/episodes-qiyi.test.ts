import { afterEach, expect, test } from 'vitest';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { Ledger } from '../../services/workflow/src/db/client.js';
import { materialLibrary } from '../../services/workflow/src/materials.js';
import { productionService } from '../../services/workflow/src/production/service.js';
import { episodeService } from '../../services/workflow/src/production/episodes.js';
import { externalTools } from '../../services/workflow/src/mcp/external-tools.js';
import { wanAdapter } from '../../packages/providers/src/video/adapters.js';
import { FANYING_QIYI_PROJECT_ID, projectRoles, stories } from '../../packages/contracts/src/project-library.js';

const root = process.cwd();
const workerFile = path.join(JSON.parse(readFileSync(path.join(root, '.local/dev-paths.json'), 'utf8')).cacheRoot, 'build/db-worker.cjs');
const cleanup: string[] = [];

afterEach(() => {
  while (cleanup.length) {
    rmSync(cleanup.pop()!, { recursive: true, force: true });
  }
});

function tempDir() {
  const dir = path.join(tmpdir(), 'lumi-qiyi-' + randomUUID());
  mkdirSync(dir, { recursive: true });
  cleanup.push(dir);
  return dir;
}

function makeFakeWav(): Buffer {
  // Minimal valid 44-byte WAV header + 1600 bytes of silence
  const dataSize = 1600;
  const buf = Buffer.alloc(44 + dataSize);
  buf.write('RIFF', 0);
  buf.writeUInt32LE(36 + dataSize, 4);
  buf.write('WAVE', 8);
  buf.write('fmt ', 12);
  buf.writeUInt32LE(16, 16);
  buf.writeUInt16LE(1, 20);
  buf.writeUInt16LE(1, 22);
  buf.writeUInt32LE(16000, 24);
  buf.writeUInt32LE(32000, 28);
  buf.writeUInt16LE(2, 32);
  buf.writeUInt16LE(16, 34);
  buf.write('data', 36);
  buf.writeUInt32LE(dataSize, 40);
  return buf;
}

test('fanying-qiyi registers 12 animal six-view assets and dedicated rules with verified SHA-256', () => {
  const lib = materialLibrary(root);
  const items = lib.list(FANYING_QIYI_PROJECT_ID);
  const animals = items.filter((item) => item.id.startsWith('animal-'));
  expect(animals).toHaveLength(12);
  for (const animal of animals) {
    const ref = lib.reference(animal.id, FANYING_QIYI_PROJECT_ID);
    expect(ref.mime).toBe('image/png');
    expect(ref.bytes.length).toBeGreaterThan(100_000);
  }
  const story = lib.get('qiyi-adventure', FANYING_QIYI_PROJECT_ID);
  expect(story.text).toContain('Audio 1');
  expect(story.text).toContain('20 秒以内');
  const qiyiRoles = projectRoles(FANYING_QIYI_PROJECT_ID);
  expect(qiyiRoles.some((r) => r.id === 'kai')).toBe(true);
  expect(qiyiRoles.find((r) => r.id === 'funuonuo-plush')?.title).toBe('弗糯糯（毛绒四视图）');
  const nuonuoRef = lib.reference('funuonuo-plush', FANYING_QIYI_PROJECT_ID);
  expect(nuonuoRef.mime).toBe('image/jpeg');
  expect(nuonuoRef.bytes.length).toBeGreaterThan(100_000);
  expect(qiyiRoles.find((r) => r.id === 'giraffe-phoebe-plush')?.title).toBe('长颈鹿菲比（毛绒四视图）');
  const giraffePhoebeRef = lib.reference('giraffe-phoebe-plush', FANYING_QIYI_PROJECT_ID);
  expect(giraffePhoebeRef.mime).toBe('image/jpeg');
  expect(giraffePhoebeRef.bytes.length).toBeGreaterThan(100_000);
  for (const id of [
    'leina-plush',
    'luohua-plush',
    'kai-plush',
    'xinai-plush',
    'feiyun-plush',
    'ailu-plush',
    'liliya-plush',
    'xueli-plush',
    'dafeiyu-2d',
    'dafeiyu-basin-2d',
    'niulai',
    'naiwa',
    'meituan-kangaroo',
  ]) {
    const r = qiyiRoles.find((x) => x.id === id);
    expect(r).toBeTruthy();
    const ref = lib.reference(id, FANYING_QIYI_PROJECT_ID);
    expect(ref.mime).toBe('image/jpeg');
    expect(ref.bytes.length).toBeGreaterThan(100_000);
  }
  expect(qiyiRoles.find((r) => r.id === 'niulai')?.title).toBe('牛来（3D 四视图）');
  expect(qiyiRoles.find((r) => r.id === 'naiwa')?.title).toBe('奶娃（奶蛙 · 3D 四视图）');
  expect(qiyiRoles.find((r) => r.id === 'meituan-kangaroo')?.title).toBe('美团袋鼠（肥嘟嘟 · 3D 四视图）');
  expect(() => lib.reference('niulai', 'fanying')).toThrow('MATERIAL_NOT_FOUND');
  expect(() => lib.reference('naiwa', 'fanying')).toThrow('MATERIAL_NOT_FOUND');
  expect(() => lib.reference('meituan-kangaroo', 'fanying')).toThrow('MATERIAL_NOT_FOUND');
  expect(qiyiRoles.find((r) => r.id === 'xinai-plush')?.voiceWhitelist).toContain('汐奈~汐奈');
  expect(qiyiRoles.find((r) => r.id === 'feiyun-plush')?.voiceWhitelist).toContain('云云~~');
  expect(qiyiRoles.find((r) => r.id === 'ailu-plush')?.voiceWhitelist).toContain('露露~');
  expect(qiyiRoles.find((r) => r.id === 'liliya-plush')?.voiceWhitelist).toContain('ya~ya~');
  expect(qiyiRoles.find((r) => r.id === 'xueli-plush')?.voiceWhitelist).toContain('莉莉~~');
  expect(qiyiRoles.find((r) => r.id === 'animal-01-red-scarf-giraffe')?.title).toBe('蕾娜·长颈鹿');
  expect(qiyiRoles.find((r) => r.id === 'animal-03-goggles-spider')?.title).toBe('汐奈·米白蜘蛛');
  expect(qiyiRoles.find((r) => r.id === 'animal-07-braid-alpaca')?.title).toBe('莉莉娅·白羊驼');
  expect(qiyiRoles.find((r) => r.id === 'animal-09-cap-chameleon')?.title).toBe('绯云·粉紫变色龙');
  expect(qiyiRoles.find((r) => r.id === 'animal-11-baiyuekui-yak')?.title).toBe('白月魁（白老板）·雪白长毛牦牛');
  expect(qiyiRoles.find((r) => r.id === 'animal-12-red-scarf-dachshund')?.title).toBe('蕾娜·棕色腊肠犬');
});

test('HappyWan adapter transmits reference_audio Base64 data URI alongside reference_image', async () => {
  let sentBody: any = null;
  const adapter = wanAdapter(async (_url, init) => {
    sentBody = JSON.parse(String(init?.body ?? '{}'));
    return new Response(JSON.stringify({ output: { task_id: 'hw-audio-task-1' } }), { status: 200 });
  });
  const res = await adapter.create(
    { baseUrl: 'https://ws-1.cn-beijing.maas.aliyuncs.com/api/v1', apiKey: 'test-key' },
    {
      upstreamModel: 'happywan',
      prompt: '画面中的我贴合音频1松弛口语说话',
      resolution: '480p',
      ratio: '9:16',
      durationSeconds: 12,
      referenceImages: [{ mime: 'image/png', base64: 'iVBORw0KGgo=' }],
      referenceAudios: [{ mime: 'audio/mpeg', base64: 'SUQzBAAAAAA=' }],
    },
  );
  expect(res.taskId).toBe('hw-audio-task-1');
  expect(sentBody.model).toBe('happywan');
  expect(sentBody.parameters.reference_task_type).toBe('reference');
  expect(sentBody.input.media).toEqual([
    { type: 'reference_image', url: 'data:image/png;base64,iVBORw0KGgo=' },
    { type: 'reference_audio', url: 'data:audio/mpeg;base64,SUQzBAAAAAA=' },
  ]);
});

test('episode pipeline supports MCP upsert, custom asset rename, HappyWan voice quote/confirm, and ffmpeg compose', async () => {
  const dir = tempDir();
  const dbPath = path.join(dir, 'ledger.sqlite');
  const home = path.join(dir, 'home');
  const desktopDir = path.join(dir, 'desktop');
  mkdirSync(home, { recursive: true });
  mkdirSync(desktopDir, { recursive: true });

  const fixtureVideo = readFileSync(path.join(root, 'vendor/beatdesign/tests/fixtures/tiny-black.mp4'));
  const ledger = new Ledger(workerFile, dbPath, 'test-approval-key');
  await ledger.ready;

  try {
    await ledger.call('workspace.bootstrap');

    let capturedRequest: any = null;
    const prod = productionService({
      ledger,
      source: root,
      home,
      desktopDir,
      storyTitle: (id) => stories.find((s) => s.id === id)?.title ?? '奇异动物奇遇',
      videoKey: () => 'fake-wan-key',
      adapter: () => ({
        async create(_ep, req) {
          capturedRequest = req;
          return { taskId: 'task-' + randomUUID().slice(0, 8) };
        },
        async query() {
          return { state: 'succeeded', videoUrl: 'http://127.0.0.1/fake.mp4', usage: { seconds: 10 } };
        },
      }),
      fetchImpl: async () => new Response(fixtureVideo, { status: 200 }),
    });
    await prod.saveSettings({
      wan: { baseUrl: 'http://127.0.0.1:18080/api/v1' },
      pollIntervalMs: 0,
    });

    const epSvc = episodeService({ ledger, source: root, home, desktopDir, production: prod });
    const lib = materialLibrary(root);
    const mcp = externalTools({ ledger, library: lib, production: () => prod, episodes: () => epSvc });

    // 1. Import default protagonist voice audio
    const wavPath = path.join(dir, 'protagonist-sample.wav');
    writeFileSync(wavPath, makeFakeWav());
    const voice = await epSvc.importVoice({
      projectId: FANYING_QIYI_PROJECT_ID,
      name: '随性男声-主声线',
      filePath: wavPath,
      setDefault: true,
    });
    expect(voice.isDefault).toBe(true);

    // 2. Rename a provisional animal asset cleanly
    await epSvc.saveAssetMeta({
      projectId: FANYING_QIYI_PROJECT_ID,
      assetId: 'animal-01-red-scarf-giraffe',
      displayName: '鹿鹿·长颈鹿',
      category: '动物六视图',
      scaleHint: '3米高',
      voiceWhitelist: '咕呜',
      notes: '已确认角色名',
    });
    const assets = await epSvc.listAssets(FANYING_QIYI_PROJECT_ID);
    expect(assets.find((a) => a.assetId === 'animal-01-red-scarf-giraffe')?.displayName).toBe('鹿鹿·长颈鹿');
    expect(assets.find((a) => a.assetId === 'niulai')?.category).toBe('热梗角色');
    expect(assets.find((a) => a.assetId === 'naiwa')?.category).toBe('热梗角色');
    expect(assets.find((a) => a.assetId === 'meituan-kangaroo')?.category).toBe('热梗角色');

    // 3. Upsert finalized episode via MCP tool
    const sessionKey = randomUUID();
    const created = (await mcp({
      sessionKey,
      client: 'gemini',
      tool: 'lumi_episode_upsert',
      args: {
        project: '凡应-奇异',
        episodeNo: 1,
        title: '后山撞见长颈鹿？',
        openingLine: '蕾娜，这野生动物多',
        summary: '开场提醒野生动物多，下一秒长颈鹿走近互动',
        seriesMode: 'standalone',
        modelId: 'happywan',
        scriptText: 'Beat1: 车旁提醒 -> Beat2: 长颈鹿靠近 -> Beat3: 喂食互动',
        assetIds: ['leina', 'animal-01-red-scarf-giraffe'],
        shots: [
          {
            id: 'shot-1',
            shotNo: 1,
            title: '开场偶遇',
            durationSeconds: 10,
            aspectRatio: '9:16',
            prompt: '户外POV，@图1 蕾娜，@图2 鹿鹿，画外男声贴合音频1说：蕾娜，这野生动物多',
            roles: ['leina', 'animal-01-red-scarf-giraffe'],
            useEpisodeVoice: true,
          },
        ],
        subtitles: [
          { id: 's1', startSec: 0, endSec: 0.8, text: '蕾娜，这野生动物多', style: 'normal' },
          { id: 's2', startSec: 0.8, endSec: 1.5, text: '(不会啦不会啦)', style: 'paren' },
        ],
      },
    })) as any;
    expect(created.stages.script).toBe('done');
    expect(created.stages.assets).toBe('done');
    expect(created.stages.storyboard).toBe('done');
    expect(created.voiceAudioId).toBe(voice.id);

    // 4. Quote & explicit user confirmation -> dispatches to HappyWan with referenceAudios
    const quoted = (await epSvc.quoteEpisodes({
      projectId: FANYING_QIYI_PROJECT_ID,
      episodeIds: [created.id],
      modelId: 'happywan',
    })) as any;
    expect(quoted.boundShots[0].hasVoiceAudio).toBe(true);

    await epSvc.confirmEpisodeQuote({
      projectId: FANYING_QIYI_PROJECT_ID,
      chatId: quoted.chatId,
      quoteId: quoted.quote.quoteId,
      userConfirmation: `费用 ${quoted.quote.total} 我确认，开始生成`,
    });
    let afterVideo = await epSvc.getEpisode(FANYING_QIYI_PROJECT_ID, created.id);
    for (let i = 0; i < 40 && afterVideo.shots[0]?.jobState !== 'SAVED'; i++) {
      await new Promise((r) => setTimeout(r, 50));
      await prod.tick();
      afterVideo = await epSvc.getEpisode(FANYING_QIYI_PROJECT_ID, created.id);
    }

    expect(capturedRequest).not.toBeNull();
    expect(capturedRequest.upstreamModel).toBe('happywan');
    expect(capturedRequest.referenceImages).toHaveLength(2);
    expect(capturedRequest.referenceAudios).toHaveLength(1);
    expect(capturedRequest.referenceAudios[0].mime).toBe('audio/wav');

    expect(afterVideo.stages.video).toBe('done');
    expect(afterVideo.shots[0]!.jobState).toBe('SAVED');

    // 5. Compose via ffmpeg if installed on host
    let hasFfmpeg = false;
    try {
      execFileSync('ffmpeg', ['-version'], { stdio: 'ignore', windowsHide: true });
      hasFfmpeg = true;
    } catch {
      hasFfmpeg = false;
    }
    if (hasFfmpeg) {
      const composed = await epSvc.composeEpisode({
        projectId: FANYING_QIYI_PROJECT_ID,
        episodeId: created.id,
        burnSubtitles: true,
      });
      expect(composed.stages.compose).toBe('done');
      expect(composed.status).toBe('ready');
      expect(composed.composedPath && existsSync(composed.composedPath)).toBe(true);
      expect(composed.composedSubtitledPath && existsSync(composed.composedSubtitledPath)).toBe(true);
    }
  } finally {
    await ledger.close();
  }
});

test('fanying-qiyi auto-seeds 3 builtin voices (me/nuonuo/phoebe) and binds multi-audio to HappyWan', async () => {
  const dir = tempDir();
  const dbPath = path.join(dir, 'ledger.sqlite');
  const home = path.join(dir, 'home');
  const desktopDir = path.join(dir, 'desktop');
  mkdirSync(home, { recursive: true });
  mkdirSync(desktopDir, { recursive: true });

  const fixtureVideo = readFileSync(path.join(root, 'vendor/beatdesign/tests/fixtures/tiny-black.mp4'));
  const ledger = new Ledger(workerFile, dbPath, 'test-approval-key');
  await ledger.ready;

  try {
    await ledger.call('workspace.bootstrap');
    let capturedRequest: any = null;
    const prod = productionService({
      ledger,
      source: root,
      home,
      desktopDir,
      storyTitle: (id) => stories.find((s) => s.id === id)?.title ?? '奇异动物奇遇',
      videoKey: () => 'fake-wan-key',
      adapter: () => ({
        async create(_ep, req) {
          capturedRequest = req;
          return { taskId: 'task-multi-' + randomUUID().slice(0, 6) };
        },
        async query() {
          return { state: 'succeeded', videoUrl: 'http://127.0.0.1/fake.mp4', usage: { seconds: 12 } };
        },
      }),
      fetchImpl: async () => new Response(fixtureVideo, { status: 200 }),
    });
    await prod.saveSettings({
      wan: { baseUrl: 'http://127.0.0.1:18080/api/v1' },
      pollIntervalMs: 0,
    });

    const epSvc = episodeService({ ledger, source: root, home, desktopDir, production: prod });
    const lib = materialLibrary(root);
    const mcp = externalTools({ ledger, library: lib, production: () => prod, episodes: () => epSvc });

    // 1. Listing voices auto-seeds the 3 builtin MP3s in order: 我 / 糯糯 / 菲比
    const voices = await epSvc.listVoices(FANYING_QIYI_PROJECT_ID);
    expect(voices).toHaveLength(3);
    expect(voices[0]!.name).toContain('我');
    expect(voices[0]!.isDefault).toBe(true);
    expect(voices[1]!.name).toContain('糯糯');
    expect(voices[2]!.name).toContain('菲比');

    // 2. Upsert Episode 1 via MCP binding all 3 voices + Giraffe Phoebe & Funuonuo plush
    const voiceIds = voices.map((v) => v.id);
    const created = (await mcp({
      sessionKey: randomUUID(),
      client: 'gemini',
      tool: 'lumi_episode_upsert',
      args: {
        project: '凡应-奇异',
        episodeNo: 1,
        title: '长颈鹿菲比（草原抢糯糯）',
        openingLine: '糯糯,这野生动物多',
        summary: '现实草原越野车旁提醒别瞎跑，3米毛绒长颈鹿菲比贴脸一口叼走糯糯扬尘狂奔',
        seriesMode: 'standalone',
        modelId: 'happywan',
        scriptText: '第一期1:1草原实景复刻，绑定我/糯糯/菲比三配音',
        assetIds: ['giraffe-phoebe-plush', 'funuonuo-plush'],
        voiceAudioIds: voiceIds,
        shots: [
          {
            id: 'shot-1',
            shotNo: 1,
            title: '草原一镜到底',
            durationSeconds: 12,
            aspectRatio: '9:16',
            prompt: '现实草原POV，Image 1 长颈鹿菲比，Image 2 弗糯糯，严格绑定 Audio 1 / Audio 2 / Audio 3',
            roles: ['giraffe-phoebe-plush', 'funuonuo-plush'],
            useEpisodeVoice: true,
          },
        ],
      },
    })) as any;
    expect(created.voiceAudioIds).toEqual(voiceIds);
    expect(created.voiceAudioId).toBe(voiceIds[0]);

    // 3. Quote and confirm -> transmits all 3 MP3 reference audios in exact order
    const quoted = (await epSvc.quoteEpisodes({
      projectId: FANYING_QIYI_PROJECT_ID,
      episodeIds: [created.id],
      modelId: 'happywan',
    })) as any;
    expect(quoted.boundShots[0].hasVoiceAudio).toBe(true);
    expect(quoted.boundShots[0].voiceAudioCount).toBe(3);

    await epSvc.confirmEpisodeQuote({
      projectId: FANYING_QIYI_PROJECT_ID,
      chatId: quoted.chatId,
      quoteId: quoted.quote.quoteId,
      userConfirmation: `费用 ${quoted.quote.total} 我确认，开始生成`,
    });
    let ep = await epSvc.getEpisode(FANYING_QIYI_PROJECT_ID, created.id);
    for (let i = 0; i < 40 && ep.shots[0]?.jobState !== 'SAVED'; i++) {
      await new Promise((r) => setTimeout(r, 50));
      await prod.tick();
      ep = await epSvc.getEpisode(FANYING_QIYI_PROJECT_ID, created.id);
    }
    expect(capturedRequest).not.toBeNull();
    expect(capturedRequest.referenceImages).toHaveLength(2);
    expect(capturedRequest.referenceAudios).toHaveLength(3);
    expect(capturedRequest.referenceAudios.every((a: any) => a.mime === 'audio/mpeg')).toBe(true);
  } finally {
    await ledger.close();
  }
});
