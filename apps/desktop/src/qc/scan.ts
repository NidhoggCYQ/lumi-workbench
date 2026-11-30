import { detectCuts, grayscaleHistogram } from './cuts.js';

declare global {
  interface Window {
    lumiQC: {
      receive: (callback: (source: { url: string; second?: number }) => void) => void;
      finish: (result: unknown) => void;
    };
  }
}

function waitFor(video: HTMLVideoElement, event: 'loadeddata' | 'seeked') {
  return new Promise<void>((resolve, reject) => {
    const cleanup = () => {
      clearTimeout(timer);
      video.removeEventListener(event, ready);
      video.removeEventListener('error', failed);
    };
    const ready = () => {
      cleanup();
      resolve();
    };
    const failed = () => {
      cleanup();
      reject(new Error('VIDEO_QC_FRAME_NOT_AVAILABLE'));
    };
    const timer = setTimeout(failed, 8000);
    video.addEventListener(event, ready, { once: true });
    video.addEventListener('error', failed, { once: true });
  });
}

async function scan(source: string, coverSecond?: number) {
  const video = document.createElement('video');
  video.preload = 'auto';
  video.crossOrigin = 'anonymous';
  video.muted = true;
  const loaded = waitFor(video, 'loadeddata');
  video.src = source;
  await loaded;
  if (!Number.isFinite(video.duration) || video.duration <= 0 || !video.videoWidth) throw new Error('VIDEO_QC_INVALID_DURATION');

  const seek = async (second: number) => {
    if (second === video.currentTime) return;
    const ready = waitFor(video, 'seeked');
    video.currentTime = second;
    await ready;
  };
  if (coverSecond !== undefined) {
    if (coverSecond >= video.duration) throw new Error('VIDEO_COVER_TIME_OUT_OF_RANGE');
    await seek(coverSecond);
    const cover = document.createElement('canvas');
    cover.width = video.videoWidth;
    cover.height = video.videoHeight;
    cover.getContext('2d')!.drawImage(video, 0, 0);
    return cover.toDataURL('image/jpeg', 0.92);
  }

  const duration = Math.min(video.duration, 120);
  const sample = document.createElement('canvas');
  sample.width = sample.height = 64;
  const histogram = sample.getContext('2d', { willReadFrequently: true })!;
  const frames: { second: number; histogram: Uint32Array }[] = [];

  const contact = document.createElement('canvas');
  const cellWidth = 240;
  const cellHeight = Math.max(1, Math.min(480, Math.round((cellWidth * video.videoHeight) / video.videoWidth)));
  const count = Math.ceil(duration);
  const columns = Math.min(4, count);
  contact.width = columns * cellWidth;
  contact.height = Math.ceil(count / columns) * cellHeight;
  const grid = contact.getContext('2d')!;

  try {
    for (let frame = 0; frame / 4 < duration; frame += 1) {
      const second = frame / 4;
      await seek(second);
      histogram.drawImage(video, 0, 0, 64, 64);
      frames.push({ second, histogram: grayscaleHistogram(histogram.getImageData(0, 0, 64, 64).data) });
      if (frame % 4 === 0) {
        const x = (second % columns) * cellWidth;
        const y = Math.floor(second / columns) * cellHeight;
        grid.drawImage(video, x, y, cellWidth, cellHeight);
        grid.fillStyle = 'rgba(0, 0, 0, 0.7)';
        grid.fillRect(x, y, 44, 20);
        grid.fillStyle = '#fff';
        grid.font = '12px sans-serif';
        grid.fillText(second + 's', x + 6, y + 14);
      }
    }
    return { summary: { cuts: detectCuts(frames, 64 * 64), frames: frames.length }, png: contact.toDataURL('image/png') };
  } finally {
    video.removeAttribute('src');
    video.load();
  }
}

window.lumiQC.receive(({ url, second }) => {
  void scan(url, second).then(
    (result) => window.lumiQC.finish(result),
    () => window.lumiQC.finish(null),
  );
});
