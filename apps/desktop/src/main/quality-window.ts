import { BrowserWindow, ipcMain } from 'electron';
import { mkdir, rename, rm, writeFile } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { VideoCutScan, type VideoTechnical } from '../../../../packages/contracts/src/video-qc.js';

const RECEIVE = 'lumi:qc-result';
type PendingQuality = { id: string; technical: VideoTechnical } | null;
type PendingCover = { id: string; filePath: string; sequenceNo?: number | null; second: number } | null;
type Call = (method: string, params?: unknown) => Promise<any>;

function coverStem(filePath: string, sequenceNo?: number | null) {
  const seq =
    typeof sequenceNo === 'number' && Number.isSafeInteger(sequenceNo) && sequenceNo >= 1
      ? sequenceNo
      : Number(/^(\d+)-/.exec(path.basename(filePath))?.[1] ?? 0);
  return seq >= 1 ? `${seq}-封面` : path.parse(filePath).name;
}

export function runVideoQuality(build: string, profile: string, call: Call) {
  const target = path.join(build, 'qc/index.html');
  const expectedOrigin = pathToFileURL(target).href;
  let scanner: BrowserWindow | undefined;
  let busy = false;
  let stopped = false;

  async function scan(jobId: string, second?: number) {
    const win = new BrowserWindow({
      show: false,
      skipTaskbar: true,
      webPreferences: {
        preload: path.join(build, 'qc-preload.cjs'),
        offscreen: true,
        backgroundThrottling: false,
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: true,
      },
    });
    scanner = win;
    win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
    win.webContents.on('will-navigate', (event) => event.preventDefault());
    let cancel: (() => void) | undefined;
    try {
      await win.loadFile(target);
      return await new Promise<unknown>((resolve, reject) => {
        const onResult = (event: Electron.IpcMainEvent, data: unknown) => {
          if (
            event.sender !== win.webContents ||
            event.senderFrame?.url !== expectedOrigin ||
            event.senderFrame !== win.webContents.mainFrame
          )
            return;
          cleanup();
          resolve(data);
        };
        const cleanup = () => {
          clearTimeout(timer);
          ipcMain.removeListener(RECEIVE, onResult);
          win.removeListener('closed', fail);
        };
        const fail = () => {
          cleanup();
          reject(new Error('VIDEO_QC_WINDOW_INTERRUPTED'));
        };
        const timer = setTimeout(fail, 90000);
        cancel = cleanup;
        ipcMain.on(RECEIVE, onResult);
        win.once('closed', fail);
        win.webContents.send('lumi:qc-source', { url: 'lumi-media://job/' + jobId, second });
      });
    } finally {
      cancel?.();
      if (!win.isDestroyed()) win.destroy();
      scanner = undefined;
    }
  }

  async function makeCover(job: NonNullable<PendingCover>) {
    try {
      const raw = await scan(job.id, job.second);
      if (stopped) return;
      const mime = 'data:image/jpeg;base64,';
      if (typeof raw !== 'string' || !raw.startsWith(mime) || raw.length > 16_000_000) throw new Error('VIDEO_COVER_INVALID_FRAME');
      const file = path.join(path.dirname(job.filePath), coverStem(job.filePath, job.sequenceNo) + '.jpg');
      const temp = path.join(path.dirname(file), '.cover-' + randomUUID());
      try {
        await writeFile(temp, Buffer.from(raw.slice(mime.length), 'base64'), { flag: 'wx' });
        await rename(temp, file);
      } finally {
        await rm(temp, { force: true });
      }
      await call('videoCoverFinish', { jobId: job.id, success: true });
    } catch {
      if (!stopped) await call('videoCoverFinish', { jobId: job.id, success: false });
    }
  }

  async function tick() {
    if (busy || stopped) return;
    busy = true;
    try {
      const cover: PendingCover = await call('videoCoverNext');
      if (cover && !stopped) await makeCover(cover);
      const job: PendingQuality = await call('videoQcNext');
      if (!job || stopped) return;
      try {
        const raw = await scan(job.id);
        if (stopped) return;
        const box = raw as { summary?: unknown; png?: unknown } | null;
        const result = VideoCutScan.parse(box?.summary);
        const png = box?.png;
        const mime = 'data:image/png;base64,';
        if (typeof png !== 'string' || !png.startsWith(mime) || png.length > 16_000_000) throw new Error('VIDEO_QC_INVALID_SHEET');
        const dir = path.join(profile, 'workflow', 'qc');
        await mkdir(dir, { recursive: true });
        const file = path.join(dir, job.id + '.png');
        const temp = file + '.tmp';
        try {
          await writeFile(temp, Buffer.from(png.slice(mime.length), 'base64'));
          await rename(temp, file);
        } finally {
          await rm(temp, { force: true });
        }
        await call('videoQcFinish', { jobId: job.id, result: { ...result, technical: job.technical } });
      } catch {
        if (!stopped) await call('videoQcFinish', { jobId: job.id, result: null });
      }
    } finally {
      busy = false;
    }
  }

  const interval = setInterval(() => {
    void tick().catch(() => undefined);
  }, 1500);
  return () => {
    stopped = true;
    clearInterval(interval);
    if (scanner && !scanner.isDestroyed()) scanner.destroy();
  };
}
