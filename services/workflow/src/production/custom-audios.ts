import { createHash, randomUUID } from 'node:crypto';
import { closeSync, existsSync, fstatSync, linkSync, lstatSync, mkdirSync, openSync, readSync, unlinkSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { z } from 'zod';

export const CUSTOM_AUDIO_ID = /^audio-[a-f0-9]{64}$/;
export const MAX_AUDIO_BYTES = 15 * 1024 * 1024;

const mimeByExt = new Map<string, 'audio/mpeg' | 'audio/wav' | 'audio/mp4'>([
  ['mp3', 'audio/mpeg'],
  ['wav', 'audio/wav'],
  ['m4a', 'audio/mp4'],
  ['mp4', 'audio/mp4'],
]);

const encodedLimit = Math.ceil(MAX_AUDIO_BYTES / 3) * 4 + 16;

const SafeAudioName = z
  .string()
  .min(1)
  .max(160)
  .refine(
    (name) => !/[<>:"/\\|?*\u0000-\u001f]/.test(name) && name.trim() === name && mimeByExt.has(path.extname(name).slice(1).toLowerCase()),
    'AUDIO_REFERENCE_INVALID_FILE',
  );

function sha(bytes: Buffer | string) {
  return createHash('sha256').update(bytes).digest('hex');
}

function detectAudioFormat(bytes: Buffer): { ext: 'mp3' | 'wav' | 'm4a'; mime: 'audio/mpeg' | 'audio/wav' | 'audio/mp4' } {
  if (bytes.length < 12) throw new Error('AUDIO_REFERENCE_INVALID_FILE');
  if (bytes.toString('ascii', 0, 4) === 'RIFF' && bytes.toString('ascii', 8, 12) === 'WAVE') {
    return { ext: 'wav', mime: 'audio/wav' };
  }
  if (bytes.toString('ascii', 0, 3) === 'ID3' || (bytes[0] === 0xff && (bytes[1]! & 0xe0) === 0xe0)) {
    return { ext: 'mp3', mime: 'audio/mpeg' };
  }
  if (bytes.toString('ascii', 4, 8) === 'ftyp') {
    return { ext: 'm4a', mime: 'audio/mp4' };
  }
  throw new Error('AUDIO_REFERENCE_INVALID_FILE');
}

function readAudioFile(file: string) {
  if (!existsSync(file) || !lstatSync(file).isFile()) throw new Error('AUDIO_REFERENCE_FILE_NOT_FOUND');
  const handle = openSync(file, 'r');
  try {
    const stat = fstatSync(handle);
    if (!stat.isFile() || stat.size > MAX_AUDIO_BYTES || stat.size < 12) throw new Error('AUDIO_REFERENCE_SIZE');
    const bytes = Buffer.alloc(stat.size);
    for (let offset = 0; offset < bytes.length;) {
      const count = readSync(handle, bytes, offset, bytes.length - offset, offset);
      if (count === 0) throw new Error('AUDIO_REFERENCE_CHANGED');
      offset += count;
    }
    return bytes;
  } finally {
    closeSync(handle);
  }
}

export function customAudios(home: string) {
  const storage = path.join(home, 'custom-video-audios');
  const scope = (projectId: string) => path.join(storage, sha(projectId));

  function get(projectId: string, id: string) {
    if (!CUSTOM_AUDIO_ID.test(id)) throw new Error('AUDIO_REFERENCE_INVALID_ID');
    const dir = scope(projectId);
    if (!existsSync(dir) || !lstatSync(storage).isDirectory() || !lstatSync(dir).isDirectory()) {
      throw new Error('AUDIO_REFERENCE_NOT_IN_PROJECT');
    }
    const file = ['mp3', 'wav', 'm4a'].map((ext) => path.join(dir, id + '.' + ext)).find(existsSync);
    if (!file) throw new Error('AUDIO_REFERENCE_NOT_IN_PROJECT');
    const bytes = readAudioFile(file);
    const sha256 = sha(bytes);
    if (id !== 'audio-' + sha256) throw new Error('AUDIO_REFERENCE_CHANGED');
    const fmt = detectAudioFormat(bytes);
    return { bytes, sha256, mime: fmt.mime, ext: fmt.ext, filePath: file };
  }

  function store(projectId: string, name: string, bytes: Buffer) {
    const fmt = detectAudioFormat(bytes);
    const sha256 = sha(bytes);
    const id = 'audio-' + sha256;
    const dir = scope(projectId);
    if (existsSync(storage) && !lstatSync(storage).isDirectory()) throw new Error('AUDIO_REFERENCE_INVALID_FILE');
    mkdirSync(dir, { recursive: true });
    const file = path.join(dir, id + '.' + fmt.ext);
    if (!existsSync(file)) {
      const temp = path.join(dir, randomUUID() + '.tmp');
      try {
        writeFileSync(temp, bytes, { flag: 'wx' });
        try {
          linkSync(temp, file);
        } catch (error) {
          if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error;
        }
      } finally {
        if (existsSync(temp)) unlinkSync(temp);
      }
    }
    const verified = get(projectId, id);
    return { id, name, sha256, mime: verified.mime, bytes: verified.bytes.length, filePath: verified.filePath };
  }

  return {
    get,
    importUpload(projectId: string, rawName: unknown, rawBase64: unknown) {
      const name = SafeAudioName.parse(rawName);
      const base64 = z.string().min(8).max(encodedLimit).parse(rawBase64).replace(/^data:audio\/[a-z0-9.+-]+;base64,/i, '');
      const bytes = Buffer.from(base64, 'base64');
      if (bytes.length > MAX_AUDIO_BYTES || bytes.length < 12) throw new Error('AUDIO_REFERENCE_SIZE');
      return store(projectId, name, bytes);
    },
    importFile(projectId: string, rawFilePath: string) {
      const resolved = path.resolve(rawFilePath);
      const name = SafeAudioName.parse(path.basename(resolved));
      return store(projectId, name, readAudioFile(resolved));
    },
  };
}
