export const VIDEO_GENERATION = { modelId: 'wan-3.0', label: 'Wan 3.0', channel: 'wan', resolution: '480p' } as const;

export const VIDEO_SPEC_LOCKED = 'VIDEO_SPEC_LOCKED';
export const VIDEO_REQUOTE_MESSAGE = '新视频固定为 Wan 3.0 · 480p，请重新报价并确认。';

export function canGenerateVideo(modelId: string, resolution: string) {
  return modelId === VIDEO_GENERATION.modelId && resolution === VIDEO_GENERATION.resolution;
}

export const VIDEO_CONCURRENCY = {
  min: 1,
  max: 10,
  default: 3,
} as const;

export const MAX_REFERENCE_BYTES = 8 * 1024 * 1024;
