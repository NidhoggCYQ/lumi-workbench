import { createRequire } from 'node:module';
import { lstat, open } from 'node:fs/promises';
import path from 'node:path';
import { z } from 'zod';
import { VideoJobId, VideoTechnical, VideoCutScan, VideoQcResult } from '../../../../packages/contracts/src/video-qc.js';
import type { Ledger } from '../db/client.js';
import { videoCoverStem } from './naming.js';

const Finish = VideoJobId.extend({
  result: VideoCutScan.extend({ technical: VideoTechnical }).nullable(),
});

export function videoQuality(ledger: Ledger, cacheRoot: string, home: string) {
  const requireMedia = createRequire(path.join(cacheRoot, 'beatdesign-work/package.json'));

  async function next() {
    const job = await ledger.call<{ id: string; filePath: string; bytes: number } | null>('video.qcPending');
    if (!job) return null;
    try {
      const file = await lstat(job.filePath);
      if (!file.isFile() || file.size !== job.bytes) throw new Error('VIDEO_QC_SOURCE_CHANGED');
      const { Input, StreamSource, MP4, WEBM } = requireMedia('mediabunny');
      const handle = await open(job.filePath, 'r');
      try {
        const source = new StreamSource({
          getSize: () => file.size,
          read: async (start: number, end: number) => {
            const len = end - start;
            if (len <= 0) return new Uint8Array();
            const buf = new Uint8Array(len);
            const { bytesRead } = await handle.read(buf, 0, len, start);
            return bytesRead === len ? buf : buf.subarray(0, bytesRead);
          },
          prefetchProfile: 'fileSystem',
        });
        const input = new Input({ source, formats: [MP4, WEBM] });
        try {
          const durationSeconds = await input.computeDuration();
          const video = await input.getPrimaryVideoTrack();
          const audio = await input.getPrimaryAudioTrack();
          if (!video) throw new Error('VIDEO_QC_NO_VIDEO_TRACK');
          const stats = await video.computePacketStats();
          return {
            id: job.id,
            technical: VideoTechnical.parse({
              durationSeconds,
              width: video.displayWidth,
              height: video.displayHeight,
              fps: stats.averagePacketRate > 0 ? stats.averagePacketRate : null,
              hasAudio: Boolean(audio),
            }),
          };
        } finally {
          input.dispose();
        }
      } finally {
        await handle.close();
      }
    } catch {
      await finish({ jobId: job.id, result: null });
      return null;
    }
  }

  async function finish(raw: unknown) {
    const { jobId, result } = Finish.parse(raw);
    let saved = null;
    if (result) {
      const contactSheet = path.join(home, 'qc', jobId + '.png');
      if (!(await lstat(contactSheet)).isFile()) throw new Error('VIDEO_QC_SHEET_UNAVAILABLE');
      saved = VideoQcResult.parse({ ...result, contactSheet });
    }
    return ledger.call('video.finishQc', { jobId, result: saved });
  }

  async function finishCover(raw: unknown) {
    const { jobId, success } = VideoJobId.extend({ success: z.boolean() }).parse(raw);
    const job = await ledger.call('video.getJob', { jobId });
    let filePath = null;
    if (success) {
      filePath = path.join(path.dirname(job.filePath), videoCoverStem(job.filePath, job.sequenceNo) + '.jpg');
      if (!(await lstat(filePath)).isFile()) throw new Error('VIDEO_COVER_UNAVAILABLE');
    }
    return ledger.call('video.finishCover', { jobId, filePath });
  }

  return { next, finish, finishCover };
}
