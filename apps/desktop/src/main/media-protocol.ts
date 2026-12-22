import { createReadStream } from 'node:fs';
import { lstat } from 'node:fs/promises';
import { Readable } from 'node:stream';
import { VideoJobId, VideoQcResult } from '../../../../packages/contracts/src/video-qc.js';

type MediaJob = { state: string; filePath: string | null; bytes: number | null; qcJson?: string | null; coverPath?: string | null };
type MediaEpisode = { composedPath?: string | null; composedSubtitledPath?: string | null };

export function videoMediaRequest(
  loadJob: (jobId: string) => Promise<MediaJob>,
  loadEpisode?: (projectId: string, episodeId: string) => Promise<MediaEpisode>,
) {
  return async (request: Request): Promise<Response> => {
    const url = new URL(request.url);
    const host = url.hostname;
    if (url.username || url.password || url.port || url.search) {
      return new Response(null, { status: 404 });
    }
    if (request.method !== 'GET' && request.method !== 'HEAD') {
      return new Response(null, { status: 405, headers: { Allow: 'GET, HEAD' } });
    }
    let filePath: string;
    let size: number;
    let contentType = 'video/mp4';

    if (host === 'episode' && loadEpisode) {
      const parts = url.pathname.split('/').filter(Boolean);
      if (parts.length !== 3) return new Response(null, { status: 404 });
      const [projectId, episodeId, variant] = parts as [string, string, string];
      if (!/^[a-zA-Z0-9_-]{1,64}$/.test(projectId) || !/^[a-zA-Z0-9_-]{1,64}$/.test(episodeId)) {
        return new Response(null, { status: 404 });
      }
      try {
        const ep = await loadEpisode(projectId, episodeId);
        const stored = variant === 'clean' ? (ep.composedPath ?? ep.composedSubtitledPath) : (ep.composedSubtitledPath ?? ep.composedPath);
        if (!stored) return new Response(null, { status: 404 });
        filePath = stored;
        const file = await lstat(filePath);
        if (!file.isFile() || file.size === 0) return new Response(null, { status: 404 });
        size = file.size;
      } catch {
        return new Response(null, { status: 404 });
      }
    } else {
      const id = VideoJobId.safeParse({ jobId: url.pathname.slice(1) });
      if (!['job', 'sheet', 'cover'].includes(host) || !id.success) {
        return new Response(null, { status: 404 });
      }
      contentType = host === 'job' ? 'video/mp4' : host === 'cover' ? 'image/jpeg' : 'image/png';
      try {
        const job = await loadJob(id.data.jobId);
        if (job.state !== 'SAVED') return new Response(null, { status: 404 });
        const stored =
          host === 'job'
            ? job.filePath
            : host === 'cover'
              ? job.coverPath
              : job.qcJson && VideoQcResult.parse(JSON.parse(job.qcJson)).contactSheet;
        if (!stored) return new Response(null, { status: 404 });
        filePath = stored;
        const file = await lstat(filePath);
        if (!file.isFile() || (host === 'job' && file.size !== job.bytes) || file.size === 0) return new Response(null, { status: 404 });
        size = file.size;
      } catch {
        return new Response(null, { status: 404 });
      }
    }

    const headers = new Headers({
      'Content-Type': contentType,
      'Accept-Ranges': 'bytes',
      'Cache-Control': 'no-store',
      'Access-Control-Allow-Origin': 'null',
    });
    const range = request.headers.get('range');
    let start = 0;
    let end = size - 1;
    if (range) {
      const match = /^bytes=(\d*)-(\d*)$/.exec(range);
      if (match?.[1]) {
        start = Number(match[1]);
        end = match[2] ? Math.min(end, Number(match[2])) : end;
      } else if (match?.[2]) {
        start = Math.max(0, size - Number(match[2]));
      }
      if (!match || (!match[1] && !match[2]) || !Number.isSafeInteger(start) || !Number.isSafeInteger(end) || start > end) {
        headers.set('Content-Range', 'bytes */' + size);
        return new Response(null, { status: 416, headers });
      }
      headers.set('Content-Range', `bytes ${start}-${end}/${size}`);
    }
    headers.set('Content-Length', String(end - start + 1));
    const body = request.method === 'HEAD' ? null : Readable.toWeb(createReadStream(filePath, { start, end }));
    return new Response(body as BodyInit | null, { status: range ? 206 : 200, headers });
  };
}
