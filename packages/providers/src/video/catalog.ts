/**
 * Video generation models and the official price table used for quotes.
 *
 * Sources (checked 2026-11-30):
 * - Seedance: Volcengine Ark docs — create/query video generation task, model pricing
 *   (CNY per 1M tokens; tokens ≈ (input video s + output s) × width × height × fps / 1024,
 *   billed by usage.completion_tokens; only successful videos are billed).
 * - Wan: Alibaba Cloud Model Studio wan3.0 API reference (prices not listed there; the 480P
 *   price below is the ¥0.30/s the user was charged with the previous tool — other
 *   resolutions must be filled in on the settings page before they can be quoted).
 * Model ids and prices change; both are editable in settings. A missing price blocks quoting
 * instead of guessing.
 */

export type VideoChannelId = 'seedance' | 'wan';
export type Resolution = '480p' | '720p' | '1080p';
export type AspectRatio = '9:16' | '16:9' | '1:1';

export type VideoModel = {
  /** Stable product id used by the conversation and the ledger. */
  id: string;
  channel: VideoChannelId;
  label: string;
  /** Default provider model id (editable in settings). */
  upstreamModel: string;
  /** True when the upstream id could not be confirmed on the official pages. */
  upstreamUnverified?: true;
  resolutions: readonly Resolution[];
  minSeconds: number;
  maxSeconds: number;
  maxReferenceImages: number;
};

export const VIDEO_PRICE_TABLE_VERSION = 'price-table-2026-11-30';
export const VIDEO_PRICE_TABLE_CHECKED_AT = '2026-11-30';

export const VIDEO_MODELS: readonly VideoModel[] = [
  {
    id: 'seedance-2.0',
    channel: 'seedance',
    label: 'Seedance 2.0',
    upstreamModel: 'doubao-seedance-2-0-260128',
    resolutions: ['480p', '720p', '1080p'],
    minSeconds: 4,
    maxSeconds: 15,
    maxReferenceImages: 9,
  },
  {
    id: 'seedance-2.0-fast',
    channel: 'seedance',
    label: 'Seedance 2.0 Fast',
    upstreamModel: 'doubao-seedance-2-0-fast-260128',
    resolutions: ['480p', '720p'],
    minSeconds: 4,
    maxSeconds: 15,
    maxReferenceImages: 9,
  },
  {
    id: 'seedance-2.0-mini',
    channel: 'seedance',
    label: 'Seedance 2.0 Mini',
    upstreamModel: 'doubao-seedance-2-0-mini-260615',
    resolutions: ['480p', '720p'],
    minSeconds: 4,
    maxSeconds: 15,
    maxReferenceImages: 9,
  },
  {
    id: 'seedance-2.5',
    channel: 'seedance',
    label: 'Seedance 2.5',
    upstreamModel: 'doubao-seedance-2-5-260628',
    resolutions: ['480p', '720p', '1080p'],
    minSeconds: 4,
    maxSeconds: 30,
    maxReferenceImages: 30,
  },
  {
    id: 'seedance-2.5-flash',
    channel: 'seedance',
    label: 'Seedance 2.5 Flash',
    upstreamModel: 'doubao-seedance-2-5-flash-261115',
    upstreamUnverified: true,
    resolutions: ['480p', '720p'],
    minSeconds: 4,
    maxSeconds: 30,
    maxReferenceImages: 10,
  },
  {
    id: 'wan-3.0',
    channel: 'wan',
    label: 'Wan 3.0',
    upstreamModel: 'wan3.0-video',
    resolutions: ['480p', '720p', '1080p'],
    minSeconds: 2,
    maxSeconds: 30,
    maxReferenceImages: 10,
  },
  {
    id: 'wan-3.0-prime',
    channel: 'wan',
    label: 'Wan 3.0 Prime',
    upstreamModel: 'wan3.0-video-prime',
    resolutions: ['480p', '720p', '1080p'],
    minSeconds: 2,
    maxSeconds: 30,
    maxReferenceImages: 10,
  },
];

/**
 * Default prices. Seedance: CNY per 1M tokens (no input video). Wan: CNY per second.
 * `null` = not published where we could verify; quoting requires the user to fill it in.
 */
export const DEFAULT_VIDEO_PRICES: Readonly<Record<string, Partial<Record<Resolution, number | null>>>> = {
  'seedance-2.0': { '480p': 46, '720p': 46, '1080p': 51 },
  'seedance-2.0-fast': { '480p': 37, '720p': 37 },
  'seedance-2.0-mini': { '480p': 23, '720p': 23 },
  'seedance-2.5': { '480p': 70, '720p': 70, '1080p': 77 },
  'seedance-2.5-flash': { '480p': 46, '720p': 46 },
  'wan-3.0': { '480p': 0.3, '720p': null, '1080p': null },
  'wan-3.0-prime': { '480p': null, '720p': null, '1080p': null },
};

export function videoModel(id: string): VideoModel {
  const model = VIDEO_MODELS.find((item) => item.id === id);
  if (!model) throw new Error('VIDEO_MODEL_UNKNOWN');
  return model;
}

/** Output frame size used by Ark's token formula (area is the same for portrait/landscape). */
const FRAME_AREA: Record<Resolution, number> = {
  '480p': 854 * 480,
  '720p': 1280 * 720,
  '1080p': 1920 * 1080,
};
const SEEDANCE_FPS = 24;

export type PriceInput = { modelId: string; resolution: Resolution; durationSeconds: number };
export type PriceResult = {
  /** Amount in fen (0.01 CNY), rounded up. */
  amountFen: number;
  basis: string;
};

/**
 * Price for one video from the price table. Throws VIDEO_PRICE_MISSING when the table has
 * no price for this model/resolution, so a quote is never invented.
 */
export function priceVideo(
  input: PriceInput,
  prices: Record<string, Partial<Record<Resolution, number | null>>> = DEFAULT_VIDEO_PRICES,
): PriceResult {
  const model = videoModel(input.modelId);
  if (!model.resolutions.includes(input.resolution)) throw new Error('VIDEO_RESOLUTION_UNSUPPORTED');
  if (!Number.isInteger(input.durationSeconds) || input.durationSeconds < model.minSeconds || input.durationSeconds > model.maxSeconds) {
    throw new Error('VIDEO_DURATION_OUT_OF_RANGE');
  }
  const unit = prices[model.id]?.[input.resolution];
  if (unit === null || unit === undefined || !(unit >= 0)) throw new Error('VIDEO_PRICE_MISSING');
  if (model.channel === 'seedance') {
    const tokens = (input.durationSeconds * FRAME_AREA[input.resolution] * SEEDANCE_FPS) / 1024;
    const fen = Math.ceil(((tokens * unit) / 1_000_000) * 100 - 1e-9);
    return { amountFen: fen, basis: `约 ${Math.round(tokens).toLocaleString('en-US')} token × ¥${unit}/百万 token` };
  }
  const fen = Math.ceil(input.durationSeconds * unit * 100 - 1e-9);
  return { amountFen: fen, basis: `${input.durationSeconds} 秒 × ¥${unit}/秒` };
}

export function formatFen(fen: number): string {
  return '¥' + (fen / 100).toFixed(2);
}
