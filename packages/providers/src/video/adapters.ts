/**
 * HTTP adapters for the two video platforms. One create call per attempt; never retried here.
 *
 * Error contract (relied on by the dispatcher's "never resubmit" rule):
 * - `VideoSubmitRejected`: the platform answered 400/401/403/404 with an error body, so the task
 *   was definitely NOT created (nothing charged). Safe to record as rejected.
 * - Any other thrown error (network, timeout, 429, 5xx, unparsable body): the outcome is UNKNOWN
 *   and the caller must only query the original request — never create again.
 */
import type { AspectRatio, Resolution } from './catalog.js';

export type ReferenceImage = { mime: 'image/png' | 'image/jpeg' | 'image/webp'; base64: string };
export type ReferenceAudio = { mime: 'audio/mpeg' | 'audio/mp3' | 'audio/wav' | 'audio/mp4'; base64: string };

export type VideoTaskRequest = {
  upstreamModel: string;
  prompt: string;
  resolution: Resolution;
  ratio: AspectRatio;
  durationSeconds: number;
  referenceImages: ReferenceImage[];
  referenceAudios?: ReferenceAudio[];
};

export type TaskState = 'queued' | 'running' | 'succeeded' | 'failed' | 'cancelled' | 'expired' | 'unknown';

export type TaskStatus = {
  state: TaskState;
  videoUrl?: string;
  /** Seedance: completion tokens. Wan: billed output seconds. */
  usage?: { tokens?: number; seconds?: number; servedModel?: string };
  errorCode?: string;
  errorMessage?: string;
};

export type ChannelEndpoint = { baseUrl: string; apiKey: string };

export interface VideoAdapter {
  create(endpoint: ChannelEndpoint, request: VideoTaskRequest): Promise<{ taskId: string }>;
  query(endpoint: ChannelEndpoint, taskId: string): Promise<TaskStatus>;
}

export class VideoSubmitRejected extends Error {
  constructor(
    readonly httpStatus: number,
    readonly platformCode: string,
    readonly platformMessage: string,
  ) {
    super('VIDEO_SUBMIT_REJECTED_' + httpStatus);
  }
}

type FetchLike = typeof fetch;
const REJECTING = new Set([400, 401, 403, 404]);

async function readJson(response: Response): Promise<any> {
  const text = await response.text();
  try {
    return text ? JSON.parse(text) : {};
  } catch {
    return null;
  }
}

function join(base: string, path: string) {
  return base.replace(/\/+$/, '') + path;
}

function dataUri(image: ReferenceImage) {
  return `data:${image.mime};base64,${image.base64}`;
}

function audioDataUri(audio: ReferenceAudio) {
  return `data:${audio.mime};base64,${audio.base64}`;
}

/** Volcengine Ark — Seedance. Default base: https://ark.cn-beijing.volces.com/api/v3 */
export function arkAdapter(fetchImpl: FetchLike = fetch): VideoAdapter {
  return {
    async create(endpoint, request) {
      const body = {
        model: request.upstreamModel,
        content: [
          { type: 'text', text: request.prompt },
          ...request.referenceImages.map((image) => ({ type: 'image_url', image_url: { url: dataUri(image) }, role: 'reference_image' })),
        ],
        resolution: request.resolution,
        ratio: request.ratio,
        duration: request.durationSeconds,
        generate_audio: true,
        watermark: false,
      };
      const response = await fetchImpl(join(endpoint.baseUrl, '/contents/generations/tasks'), {
        method: 'POST',
        headers: { 'content-type': 'application/json', authorization: 'Bearer ' + endpoint.apiKey },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(60_000),
      });
      const json = await readJson(response);
      if (!response.ok) {
        const error = json?.error ?? {};
        if (REJECTING.has(response.status) && json && (error.code || error.message)) {
          throw new VideoSubmitRejected(response.status, String(error.code ?? ''), String(error.message ?? ''));
        }
        throw new Error('VIDEO_SUBMIT_HTTP_' + response.status);
      }
      if (!json || typeof json.id !== 'string' || !json.id) throw new Error('VIDEO_SUBMIT_RESPONSE_INVALID');
      return { taskId: json.id };
    },

    async query(endpoint, taskId) {
      const response = await fetchImpl(join(endpoint.baseUrl, '/contents/generations/tasks/' + encodeURIComponent(taskId)), {
        headers: { 'content-type': 'application/json', authorization: 'Bearer ' + endpoint.apiKey },
        signal: AbortSignal.timeout(30_000),
      });
      const json = await readJson(response);
      if (response.status === 404) return { state: 'unknown', errorCode: 'TASK_NOT_FOUND' };
      if (!response.ok || !json) throw new Error('VIDEO_QUERY_HTTP_' + response.status);
      const map: Record<string, TaskState> = {
        queued: 'queued',
        running: 'running',
        succeeded: 'succeeded',
        failed: 'failed',
        cancelled: 'cancelled',
        expired: 'expired',
      };
      const status: TaskStatus = { state: map[String(json.status)] ?? 'unknown' };
      if (json.content?.video_url) status.videoUrl = String(json.content.video_url);
      if (json.usage?.completion_tokens !== undefined) status.usage = { tokens: Number(json.usage.completion_tokens) };
      if (json.error) {
        status.errorCode = String(json.error.code ?? '');
        status.errorMessage = String(json.error.message ?? '');
      }
      return status;
    },
  };
}

const WAN_RESOLUTION: Record<Resolution, string> = { '480p': '480P', '720p': '720P', '1080p': '1080P' };
export const WAN_DEFAULT_NEGATIVE_PROMPT =
  '画面文字、字幕、水印、品牌标志、真人脸入画、多余手指、双左手、双右手、动漫手、塑料手、动漫风场景、插画风背景、卡通机械、角色分身、肢体畸变、画面闪现、切镜跳机位';

/** Alibaba Cloud Model Studio — Wan 3.0 & HappyWan. Base: https://{WorkspaceId}.cn-beijing.maas.aliyuncs.com/api/v1 */
export function wanAdapter(fetchImpl: FetchLike = fetch): VideoAdapter {
  return {
    async create(endpoint, request) {
      const isHappyWan = request.upstreamModel.startsWith('happywan');
      const mediaItems: { type: 'reference_image' | 'reference_audio'; url: string }[] = [
        ...request.referenceImages.map((image) => ({ type: 'reference_image' as const, url: dataUri(image) })),
        ...(isHappyWan && request.referenceAudios?.length
          ? request.referenceAudios.map((audio) => ({ type: 'reference_audio' as const, url: audioDataUri(audio) }))
          : []),
      ];
      const mediaField = mediaItems.length ? { media: mediaItems } : {};
      const body: Record<string, unknown> = isHappyWan
        ? {
            model: request.upstreamModel,
            input: {
              prompt: request.prompt,
              ...mediaField,
            },
            parameters: {
              reference_task_type: request.referenceAudios?.length ? 'reference' : 'auto',
              resolution: WAN_RESOLUTION[request.resolution],
              ratio: request.ratio,
              duration: request.durationSeconds,
              audio: true,
              watermark: false,
            },
          }
        : {
            model: request.upstreamModel,
            input: {
              prompt: request.prompt,
              negative_prompt: WAN_DEFAULT_NEGATIVE_PROMPT,
              ...mediaField,
            },
            parameters: {
              resolution: WAN_RESOLUTION[request.resolution],
              ratio: request.ratio,
              duration: request.durationSeconds,
              audio: true,
              prompt_extend: false,
              watermark: false,
            },
          };
      const response = await fetchImpl(join(endpoint.baseUrl, '/services/aigc/video-generation/video-synthesis'), {
        method: 'POST',
        headers: { 'content-type': 'application/json', authorization: 'Bearer ' + endpoint.apiKey, 'X-DashScope-Async': 'enable' },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(60_000),
      });
      const json = await readJson(response);
      if (!response.ok) {
        if (REJECTING.has(response.status) && json && (json.code || json.message)) {
          throw new VideoSubmitRejected(response.status, String(json.code ?? ''), String(json.message ?? ''));
        }
        throw new Error('VIDEO_SUBMIT_HTTP_' + response.status);
      }
      const taskId = json?.output?.task_id;
      if (typeof taskId !== 'string' || !taskId) throw new Error('VIDEO_SUBMIT_RESPONSE_INVALID');
      return { taskId };
    },

    async query(endpoint, taskId) {
      const response = await fetchImpl(join(endpoint.baseUrl, '/tasks/' + encodeURIComponent(taskId)), {
        headers: { authorization: 'Bearer ' + endpoint.apiKey },
        signal: AbortSignal.timeout(30_000),
      });
      const json = await readJson(response);
      if (!response.ok || !json) throw new Error('VIDEO_QUERY_HTTP_' + response.status);
      const map: Record<string, TaskState> = {
        PENDING: 'queued',
        RUNNING: 'running',
        SUCCEEDED: 'succeeded',
        FAILED: 'failed',
        CANCELED: 'cancelled',
        UNKNOWN: 'unknown',
      };
      const output = json.output ?? {};
      const status: TaskStatus = { state: map[String(output.task_status)] ?? 'unknown' };
      if (output.video_url) status.videoUrl = String(output.video_url);
      if (json.usage) {
        status.usage = {
          seconds: Number(json.usage.output_video_duration ?? json.usage.video_duration ?? json.usage.duration ?? 0),
          ...(json.usage.served_model ? { servedModel: String(json.usage.served_model) } : {}),
        };
      }
      if (output.code || output.message) {
        status.errorCode = String(output.code ?? '');
        status.errorMessage = String(output.message ?? '');
      }
      return status;
    },
  };
}

export function adapterFor(channel: 'seedance' | 'wan', fetchImpl: FetchLike = fetch): VideoAdapter {
  return channel === 'seedance' ? arkAdapter(fetchImpl) : wanAdapter(fetchImpl);
}

export const DEFAULT_ARK_BASE = 'https://ark.cn-beijing.volces.com/api/v3';
export function wanBaseUrl(workspaceId: string, region = 'cn-beijing'): string {
  if (!/^[A-Za-z0-9-]{1,64}$/.test(workspaceId)) throw new Error('WAN_WORKSPACE_ID_INVALID');
  return `https://${workspaceId}.${region}.maas.aliyuncs.com/api/v1`;
}
