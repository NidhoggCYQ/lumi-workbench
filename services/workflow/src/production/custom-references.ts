import { createHash, randomUUID } from 'node:crypto';
import { existsSync, lstatSync, mkdirSync, openSync, fstatSync, readSync, closeSync, linkSync, unlinkSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { z } from 'zod';
import { MAX_REFERENCE_BYTES } from '../../../../packages/contracts/src/video-settings.js';

export const CUSTOM_REFERENCE_ID = /^custom-[a-f0-9]{64}$/;

const formatByExt = new Map([
  ['png', 'image/png'],
  ['jpg', 'image/jpeg'],
  ['jpeg', 'image/jpeg'],
  ['webp', 'image/webp'],
]);
const encodedLimit = Math.ceil(MAX_REFERENCE_BYTES / 3) * 4;
const SafeFileName = z
  .string()
  .min(1)
  .max(160)
  .refine(
    (name) => !/[<>:"/\\|?*\u0000-\u001f]/.test(name) && name.trim() === name && formatByExt.has(path.extname(name).slice(1).toLowerCase()),
    'VIDEO_REFERENCE_INVALID_FILE',
  );

function sha(bytes: Buffer | string) {
  return createHash('sha256').update(bytes).digest('hex');
}

function format(bytes: Buffer) {
  if (bytes.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])) && bytes.toString('ascii', 12, 16) === 'IHDR') {
    return { ext: 'png', mime: 'image/png' } as const;
  }
  if (bytes.length >= 4 && bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255) return { ext: 'jpg', mime: 'image/jpeg' } as const;
  if (bytes.length >= 16 && bytes.toString('ascii', 0, 4) === 'RIFF' && bytes.toString('ascii', 8, 12) === 'WEBP') {
    return { ext: 'webp', mime: 'image/webp' } as const;
  }
  throw new Error('VIDEO_REFERENCE_INVALID_FILE');
}

function readImage(file: string) {
  if (!lstatSync(file).isFile()) throw new Error('VIDEO_REFERENCE_INVALID_FILE');
  const handle = openSync(file, 'r');
  try {
    const stat = fstatSync(handle);
    if (!stat.isFile() || stat.size > MAX_REFERENCE_BYTES || stat.size < 4) throw new Error('VIDEO_REFERENCE_SIZE');
    const bytes = Buffer.alloc(stat.size);
    for (let offset = 0; offset < bytes.length;) {
      const count = readSync(handle, bytes, offset, bytes.length - offset, offset);
      if (count === 0) throw new Error('VIDEO_REFERENCE_CHANGED');
      offset += count;
    }
    return bytes;
  } finally {
    closeSync(handle);
  }
}

export function customReferences(home: string, inbox: string) {
  const storage = path.join(home, 'custom-video-references');
  const scope = (projectId: string) => path.join(storage, sha(projectId));
  function get(projectId: string, id: string) {
    if (!CUSTOM_REFERENCE_ID.test(id)) throw new Error('VIDEO_REFERENCE_INVALID_ID');
    const dir = scope(projectId);
    if (!existsSync(dir) || !lstatSync(storage).isDirectory() || !lstatSync(dir).isDirectory())
      throw new Error('VIDEO_REFERENCE_NOT_IN_PROJECT');
    const file = ['png', 'jpg', 'webp'].map((ext) => path.join(dir, id + '.' + ext)).find(existsSync);
    if (!file) throw new Error('VIDEO_REFERENCE_NOT_IN_PROJECT');
    const bytes = readImage(file);
    const sha256 = sha(bytes);
    if (id !== 'custom-' + sha256) throw new Error('VIDEO_REFERENCE_CHANGED');
    return { bytes, sha256, mime: format(bytes).mime };
  }

  function store(projectId: string, name: string, bytes: Buffer) {
    const image = format(bytes);
    if (formatByExt.get(path.extname(name).slice(1).toLowerCase()) !== image.mime) throw new Error('VIDEO_REFERENCE_INVALID_FILE');
    const sha256 = sha(bytes);
    const id = 'custom-' + sha256;
    const dir = scope(projectId);
    if (existsSync(storage) && !lstatSync(storage).isDirectory()) throw new Error('VIDEO_REFERENCE_INVALID_FILE');
    mkdirSync(dir, { recursive: true });
    if (!lstatSync(storage).isDirectory() || !lstatSync(dir).isDirectory()) throw new Error('VIDEO_REFERENCE_INVALID_FILE');
    const file = path.join(dir, id + '.' + image.ext);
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
    get(projectId, id);
    return { id, name, sha256 };
  }

  return {
    inbox,
    get,
    importUpload(projectId: string, rawName: unknown, rawBase64: unknown) {
      const name = SafeFileName.parse(rawName);
      const base64 = z.string().min(8).max(encodedLimit).parse(rawBase64);
      const bytes = Buffer.from(base64, 'base64');
      if (bytes.length > MAX_REFERENCE_BYTES || bytes.toString('base64') !== base64) throw new Error('VIDEO_REFERENCE_SIZE');
      return store(projectId, name, bytes);
    },
    importInbox(projectId: string, rawName: unknown) {
      const name = SafeFileName.parse(rawName);
      if (!existsSync(inbox) || !lstatSync(inbox).isDirectory()) throw new Error('VIDEO_REFERENCE_FOLDER_UNAVAILABLE');
      const file = path.join(inbox, name);
      if (!existsSync(file)) throw new Error('VIDEO_REFERENCE_FILE_NOT_FOUND');
      return store(projectId, name, readImage(file));
    },
  };
}
