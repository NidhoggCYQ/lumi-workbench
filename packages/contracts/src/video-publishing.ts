import { z } from 'zod';
import { VideoJobId } from './video-qc.js';

export const VideoTitle = VideoJobId.extend({ title: z.string().trim().min(1).max(120) });
export const VideoCover = VideoJobId.extend({ second: z.number().min(0).max(120) });

const Suffix = z
  .string()
  .trim()
  .regex(/^[\p{L}\p{N}][\p{L}\p{N}_-]{0,19}$/u);
export const PublishAccounts = z.strictObject({
  accounts: z
    .array(z.strictObject({ name: z.string().trim().min(1).max(40), suffix: Suffix }))
    .max(50)
    .refine(
      (accounts) => new Set(accounts.map(({ suffix }) => suffix.toLowerCase())).size === accounts.length,
      'VIDEO_REVIEW_DUPLICATE_SUFFIX',
    ),
});
const CheckFlags = { watched: z.boolean(), heard: z.boolean() };
export const VideoReview = z.discriminatedUnion('action', [
  VideoJobId.extend({ action: z.literal('approve'), account: Suffix, ...CheckFlags }),
  VideoJobId.extend({ action: z.literal('discard'), ...CheckFlags }),
]);
