export const VIDEO_GENERATION = { modelId: 'wan-3.0', label: 'Wan 3.0', channel: 'wan', resolution: '480p' } as const;

export const VIDEO_GENERATION_MODELS = [
  { modelId: 'wan-3.0', label: 'Wan 3.0', channel: 'wan', resolution: '480p', folder: 'Wan3.0' },
  { modelId: 'happywan', label: 'HappyWan', channel: 'wan', resolution: '480p', folder: 'HappyWan' },
] as const;

export type AllowedVideoModelId = (typeof VIDEO_GENERATION_MODELS)[number]['modelId'];

export const VIDEO_ALLOWED_MODEL_IDS = VIDEO_GENERATION_MODELS.map((entry) => entry.modelId) as [
  AllowedVideoModelId,
  ...AllowedVideoModelId[],
];

export const VIDEO_SPEC_LOCKED = 'VIDEO_SPEC_LOCKED';
export const VIDEO_REQUOTE_MESSAGE = '新视频固定为阿里云百炼 480p（Wan 3.0 / HappyWan），请重新报价并确认。';

export function canGenerateVideo(modelId: string, resolution: string) {
  return VIDEO_GENERATION_MODELS.some((entry) => entry.modelId === modelId && entry.resolution === resolution);
}

export function videoFolderFor(modelId: string | null | undefined, channel: string): string {
  const matched = modelId ? VIDEO_GENERATION_MODELS.find((entry) => entry.modelId === modelId) : undefined;
  if (matched) return matched.folder;
  return channel === 'seedance' ? 'Seedance' : 'Wan3.0';
}

export const VIDEO_CONCURRENCY = {
  min: 1,
  max: 10,
  default: 3,
} as const;

export const MAX_REFERENCE_BYTES = 8 * 1024 * 1024;
