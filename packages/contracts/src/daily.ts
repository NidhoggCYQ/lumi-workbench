import { z } from 'zod';
import { WorkspaceId } from './workspace.js';

export const DailyKey = z.strictObject({ quoteId: WorkspaceId, itemNo: z.number().int().min(1).max(20) });
export const DailyScope = z.strictObject({ projectId: WorkspaceId });
export const DailyProgress = z.enum(['pending', 'failed', 'succeeded', 'published', 'discarded']);
const Change = z.discriminatedUnion('field', [
  z.strictObject({ field: z.literal('title'), value: z.string().trim().max(120) }),
  z.strictObject({ field: z.literal('account'), value: z.string().trim().max(20).nullable() }),
  z.strictObject({ field: z.literal('progress'), value: DailyProgress.nullable() }),
]);
export const DailyEdit = DailyKey.extend({ projectId: WorkspaceId, change: Change });
export const DailySync = DailyScope.extend({ rows: z.array(DailyKey).min(1).max(500) });
export const DailyDeleteDrafts = DailyScope.extend({ rows: z.array(DailyKey).min(1).max(500) });

export type DailyKey = z.infer<typeof DailyKey>;
export type DailyProgress = z.infer<typeof DailyProgress>;
export type DailyRow = DailyKey & {
  videoId: string;
  jobId: string | null;
  sequenceNo: number | null;
  createdAt: number;
  batchDate: string | null;
  batchNo: number;
  storyId: string;
  title: string;
  publishTitle: string | null;
  publishTitleSource: string | null;
  category: string;
  prompt: string;
  modelId: string;
  channel: string;
  durationSeconds: number;
  filePath: string | null;
  coverPath: string | null;
  progress: DailyProgress;
  account: string | null;
  cloudState: string;
  derivativePaths: string[];
};
