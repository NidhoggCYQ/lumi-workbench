import { z } from 'zod';
import { fishingStoryIds } from './project-library.js';
import { WorkspaceId } from './workspace.js';

export const EpisodeId = z.string().regex(/^[a-zA-Z0-9_-]{1,64}$/, 'EPISODE_ID_INVALID');
export const ShotId = z.string().regex(/^[a-zA-Z0-9_-]{1,64}$/, 'SHOT_ID_INVALID');
export const AudioRefId = z.string().regex(/^audio-[a-f0-9]{64}$/, 'AUDIO_REF_ID_INVALID');

export const EpisodeStageState = z.enum(['idle', 'active', 'done', 'failed']);
export type EpisodeStageState = z.infer<typeof EpisodeStageState>;

export const EpisodeStages = z.strictObject({
  script: EpisodeStageState,
  assets: EpisodeStageState,
  storyboard: EpisodeStageState,
  video: EpisodeStageState,
  compose: EpisodeStageState,
});
export type EpisodeStages = z.infer<typeof EpisodeStages>;

export const EpisodeSubtitleLine = z.strictObject({
  id: z.string().min(1).max(64),
  startSec: z.number().min(0).max(600),
  endSec: z.number().min(0.1).max(600),
  text: z.string().min(1).max(120),
  style: z.enum(['normal', 'paren', 'sfx']).default('normal'),
  speaker: z.string().max(32).optional(),
});
export type EpisodeSubtitleLine = z.infer<typeof EpisodeSubtitleLine>;

export const EpisodeShot = z.strictObject({
  id: ShotId,
  shotNo: z.number().int().min(1).max(20),
  title: z.string().min(1).max(40),
  durationSeconds: z.number().int().min(2).max(45),
  aspectRatio: z.enum(['9:16', '16:9', '1:1']).default('9:16'),
  prompt: z.string().max(12000).default(''),
  roles: z.array(z.string().min(1).max(120)).max(10).default([]),
  useEpisodeVoice: z.boolean().default(true),
  voiceAudioId: AudioRefId.nullable().optional(),
  voiceAudioIds: z.array(AudioRefId).max(5).optional(),
  quoteId: z.string().max(40).nullable().optional(),
  quoteItemNo: z.number().int().min(1).max(20).nullable().optional(),
  jobId: z.string().max(64).nullable().optional(),
});
export type EpisodeShot = z.infer<typeof EpisodeShot>;

export const EpisodeSeriesMode = z.enum(['standalone', 'serial']);
export type EpisodeSeriesMode = z.infer<typeof EpisodeSeriesMode>;

export const FishingBrief = z.strictObject({
  storyId: z.enum(fishingStoryIds).default('fish-relay'),
  ending: z.enum(['story', 'gameplay']).default('story'),
  code: z.string().trim().max(48).default(''),
  tags: z.string().trim().max(100).default(''),
  previous: z.string().trim().max(500).default(''),
  payoff: z.string().trim().max(500).default(''),
  next: z.string().trim().max(500).default(''),
  recording: z.string().trim().max(260).default(''),
  timeRange: z.string().trim().max(90).default(''),
  transition: z.string().trim().max(500).default(''),
  action: z.string().trim().max(160).default(''),
  review: z.string().trim().max(1600).default(''),
});
export type FishingBrief = z.infer<typeof FishingBrief>;

export const EpisodeUpsertInput = z.strictObject({
  projectId: WorkspaceId,
  id: EpisodeId.optional(),
  episodeNo: z.number().int().min(1).max(999).optional(),
  title: z.string().trim().min(1).max(80),
  openingLine: z.string().trim().max(240).default(''),
  summary: z.string().trim().max(400).default(''),
  fishing: FishingBrief.optional(),
  seriesMode: EpisodeSeriesMode.default('standalone'),
  linkedPrevEpisodeId: EpisodeId.nullable().optional(),
  modelId: z.enum(['happywan', 'wan-3.0']).default('happywan'),
  scriptText: z.string().max(24000).default(''),
  assetIds: z.array(z.string().min(1).max(120)).max(20).default([]),
  voiceAudioId: AudioRefId.nullable().optional(),
  voiceAudioIds: z.array(AudioRefId).max(5).optional(),
  shots: z.array(EpisodeShot).max(20).default([]),
  subtitles: z.array(EpisodeSubtitleLine).max(200).default([]),
});
export type EpisodeUpsertInput = z.infer<typeof EpisodeUpsertInput>;

export const EpisodeAssetMetaInput = z.strictObject({
  projectId: WorkspaceId,
  assetId: z.string().min(1).max(120),
  displayName: z.string().trim().min(1).max(60),
  category: z.string().trim().max(32).default('动物资产'),
  scaleHint: z.string().trim().max(40).default(''),
  voiceWhitelist: z.string().trim().max(120).default(''),
  notes: z.string().trim().max(1000).default(''),
  customRefId: z.string().regex(/^custom-[a-f0-9]{64}$/).optional(),
  previewDataUrl: z.string().max(16_000_000).optional(),
});
export type EpisodeAssetMetaInput = z.infer<typeof EpisodeAssetMetaInput>;

export const EpisodeVoiceImportInput = z.strictObject({
  projectId: WorkspaceId,
  name: z.string().trim().min(1).max(80),
  fileName: z.string().trim().min(1).max(160).optional(),
  base64: z.string().min(8).max(24_000_000).optional(),
  filePath: z.string().min(1).max(400).optional(),
  setDefault: z.boolean().optional(),
  notes: z.string().trim().max(240).optional(),
});
export type EpisodeVoiceImportInput = z.infer<typeof EpisodeVoiceImportInput>;

export const EpisodeComposeInput = z.strictObject({
  projectId: WorkspaceId,
  episodeId: EpisodeId,
  burnSubtitles: z.boolean().default(true),
});
export type EpisodeComposeInput = z.infer<typeof EpisodeComposeInput>;

export const EpisodeCompileInput = z.strictObject({
  projectId: WorkspaceId,
  episodeIds: z.array(EpisodeId).min(2).max(50),
  title: z.string().trim().min(1).max(80),
  useSubtitled: z.boolean().default(true),
});
export type EpisodeCompileInput = z.infer<typeof EpisodeCompileInput>;

export const EpisodeQuoteBatchInput = z.strictObject({
  projectId: WorkspaceId,
  chatId: WorkspaceId.optional(),
  episodeIds: z.array(EpisodeId).min(1).max(20),
  shotFilter: z
    .array(z.strictObject({ episodeId: EpisodeId, shotId: ShotId }))
    .max(20)
    .optional(),
  modelId: z.enum(['happywan', 'wan-3.0']).default('happywan'),
  batchDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  newBatch: z.boolean().optional(),
});
export type EpisodeQuoteBatchInput = z.infer<typeof EpisodeQuoteBatchInput>;

export type EpisodeShotView = EpisodeShot & {
  jobState: string | null;
  filePath: string | null;
  amountFen: number;
  actualFen: number | null;
  errorCode: string | null;
  errorMessage: string | null;
};

export type EpisodeView = {
  id: string;
  projectId: string;
  episodeNo: number;
  title: string;
  openingLine: string;
  summary: string;
  fishing?: FishingBrief;
  seriesMode: EpisodeSeriesMode;
  linkedPrevEpisodeId: string | null;
  modelId: 'happywan' | 'wan-3.0';
  scriptText: string;
  assetIds: string[];
  voiceAudioId: string | null;
  voiceAudioIds: string[];
  shots: EpisodeShotView[];
  subtitles: EpisodeSubtitleLine[];
  stages: EpisodeStages;
  status: 'draft' | 'in_progress' | 'ready' | 'failed';
  progressPct: number;
  costFen: number;
  composedPath: string | null;
  composedSubtitledPath: string | null;
  composedDurationSec: number | null;
  createdAt: number;
  updatedAt: number;
};

export type EpisodeAssetView = {
  assetId: string;
  displayName: string;
  builtinTitle: string | null;
  category: string;
  scaleHint: string;
  voiceWhitelist: string;
  notes: string;
  isBuiltin: boolean;
  previewUrl: string | null;
  updatedAt: number;
};

export type EpisodeVoiceView = {
  id: string;
  projectId: string;
  name: string;
  mime: string;
  bytes: number;
  durationSec: number | null;
  isDefault: boolean;
  notes: string;
  filePath: string;
  createdAt: number;
};
