import { z } from 'zod';

export const VideoJobId = z.strictObject({ jobId: z.uuid() });

export const VideoTechnical = z.strictObject({
  durationSeconds: z.number().positive(),
  width: z.number().int().positive(),
  height: z.number().int().positive(),
  fps: z.number().positive().nullable(),
  hasAudio: z.boolean(),
});
export type VideoTechnical = z.infer<typeof VideoTechnical>;

export const VideoCutScan = z.strictObject({
  cuts: z.array(z.number().min(0).max(120)).max(480),
  frames: z.number().int().min(1).max(480),
});
export const VideoQcResult = VideoCutScan.extend({
  technical: VideoTechnical,
  contactSheet: z.string().min(1),
});
export type VideoQcResult = z.infer<typeof VideoQcResult>;
