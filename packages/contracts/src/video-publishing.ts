import { z } from 'zod';
import { VideoJobId } from './video-qc.js';

export const VideoTitle = VideoJobId.extend({ title: z.string().trim().min(1).max(120) });
export const VideoCover = VideoJobId.extend({ second: z.number().min(0).max(120) });
