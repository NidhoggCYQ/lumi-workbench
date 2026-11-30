import { z } from 'zod';
import { sha } from './command.js';
import { BatchScope, WorkspaceId } from './workspace.js';

// The transport is only for the small, pinned development fixture.
export const maxSimulationResultBytes = 256 * 1024;
export const SimulationReceipt = z.strictObject({
  taskId: WorkspaceId,
  attemptId: WorkspaceId,
  state: z.literal('SUCCEEDED'),
  sha256: sha,
  bytes: z.number().int().positive().max(maxSimulationResultBytes),
});
export const VideoMetadata = z.strictObject({
  width: z.number().int().positive(),
  height: z.number().int().positive(),
  durationMs: z.number().int().positive(),
  hasAudio: z.boolean(),
});
export const ReviewSimulationResult = BatchScope.extend({
  sha256: sha,
  decision: z.enum(['PASSED', 'REJECTED']),
  watched: z.boolean(),
  listened: z.boolean(),
}).strict();
export const ArchiveSimulationResult = BatchScope.extend({ sha256: sha }).strict();

export type VideoMetadata = z.infer<typeof VideoMetadata>;
export type SimulationResult = {
  projectId: string;
  batchId: string;
  attemptId: string;
  taskId: string;
  title: string;
  sha256: string;
  bytes: number;
  metadata: VideoMetadata | null;
  review: 'NOT_CHECKED' | 'PASSED' | 'REJECTED';
  reviewedAt: number | null;
  archivedAt: number | null;
};
