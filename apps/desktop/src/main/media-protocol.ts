import { createReadStream } from 'node:fs';
import { lstat } from 'node:fs/promises';
import { Readable } from 'node:stream';
import { VideoJobId } from '../../../../packages/contracts/src/video-qc.js';

type MediaJob = { state: string; filePath: string | null; bytes: number | null };

export function videoMediaRequest(loadJob: (jobId: string) => Promise<MediaJob>) {
  return async (request: Request): Promise<Response> => {
    const url = new URL(request.url);
    const id = VideoJobId.safeParse({ jobId: url.pathname.slice(1) });
    if (url.hostname !== 'job' || url.username || url.password || url.port || url.search || !id.success) {
      return new Response(null, { status: 404 });
    }
    if (request.method !== 'GET' && request.method !== 'HEAD') {
      return new Response(null, { status: 405, headers: { Allow: 'GET, HEAD' } });
    }
    let filePath: string;
    let size: number;
    try {
      const job = await loadJob(id.data.jobId);
      if (job.state !== 'SAVED' || !job.filePath) return new Response(null, { status: 404 });
      filePath = job.filePath;
      const file = await lstat(filePath);
      if (!file.isFile() || file.size !== job.bytes || file.size === 0) return new Response(null, { status: 404 });
      size = file.size;
    } catch {
      return new Response(null, { status: 404 });
    }

    const headers = new Headers({
      'Content-Type': 'video/mp4', 'Accept-Ranges': 'bytes', 'Cache-Control': 'no-store', 'Access-Control-Allow-Origin': 'null',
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
