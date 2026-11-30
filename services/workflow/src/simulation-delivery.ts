import { createHash, randomUUID } from 'node:crypto';
import { constants } from 'node:fs';
import { lstat, link, mkdir, open, realpath, unlink } from 'node:fs/promises';
import http from 'node:http';
import { createRequire } from 'node:module';
import path from 'node:path';
import {
  ArchiveSimulationResult,
  ReviewSimulationResult,
  SimulationReceipt,
  VideoMetadata,
  maxSimulationResultBytes,
  type SimulationResult,
} from '../../../packages/contracts/src/simulation-result.js';
import { BatchScope, WorkspaceId } from '../../../packages/contracts/src/workspace.js';
import { LocalTransport } from '../../../packages/providers/src/local-transport.js';
import type { Ledger } from './db/client.js';

type Scope = ReturnType<typeof BatchScope.parse>;
const digest = (bytes: Buffer) => createHash('sha256').update(bytes).digest('hex');
const missing = (error: unknown) => (error as NodeJS.ErrnoException)?.code === 'ENOENT';

async function readBounded(file: string, size: number): Promise<Buffer> {
  const info = await lstat(file);
  if (!info.isFile() || info.size !== size) throw new Error('SIMULATION_FILE_CHANGED');
  const handle = await open(file, constants.O_RDONLY);
  try {
    const bytes = Buffer.alloc(size + 1);
    let read = 0;
    while (read < bytes.length) {
      const { bytesRead } = await handle.read(bytes, read, bytes.length - read, read);
      if (!bytesRead) break;
      read += bytesRead;
    }
    if (read !== size) throw new Error('SIMULATION_FILE_CHANGED');
    return bytes.subarray(0, size);
  } finally {
    await handle.close();
  }
}

async function verifyFile(file: string, proof: { bytes: number; sha256: string }) {
  const bytes = await readBounded(file, proof.bytes);
  if (digest(bytes) !== proof.sha256) throw new Error('SIMULATION_FILE_CHANGED');
  return bytes;
}

async function publish(file: string, bytes: Buffer) {
  const temp = path.join(path.dirname(file), '.writing-' + randomUUID());
  const handle = await open(temp, 'wx');
  try {
    try {
      await handle.writeFile(bytes);
      await handle.sync();
    } finally {
      await handle.close();
    }
    // A hard link publishes the fully flushed file in one operation without
    // replacing an existing name. Both paths are in the same owned directory.
    try {
      await link(temp, file);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error;
    }
    await verifyFile(file, { bytes: bytes.length, sha256: digest(bytes) });
  } finally {
    await unlink(temp);
  }
}

async function download(transport: LocalTransport, receipt: SimulationResult): Promise<Buffer> {
  const url = new URL('/results/' + WorkspaceId.parse(receipt.taskId), transport.origin);
  const response = await new Promise<http.IncomingMessage>((resolve, reject) => {
    http.get(url, { signal: AbortSignal.timeout(10000) }, resolve).on('error', reject);
  });
  try {
    if (
      response.statusCode !== 200 ||
      response.headers['content-type'] !== 'video/mp4' ||
      Number(response.headers['content-length']) !== receipt.bytes ||
      receipt.bytes > maxSimulationResultBytes
    ) {
      throw new Error('SIMULATION_DOWNLOAD_RESPONSE_INVALID');
    }
    const chunks: Buffer[] = [];
    let received = 0;
    for await (const chunk of response as AsyncIterable<Buffer>) {
      received += chunk.length;
      if (received > receipt.bytes) throw new Error('SIMULATION_DOWNLOAD_LENGTH_MISMATCH');
      chunks.push(chunk);
    }
    const bytes = Buffer.concat(chunks);
    if (received !== receipt.bytes || digest(bytes) !== receipt.sha256) throw new Error('SIMULATION_DOWNLOAD_HASH_MISMATCH');
    return bytes;
  } finally {
    response.destroy();
  }
}

export function simulationDelivery(ledger: Ledger, home: string, cacheRoot: string, transport: LocalTransport) {
  const active = new Set<string>();
  const requireMedia = createRequire(path.join(cacheRoot, 'beatdesign-work/package.json'));
  async function inspectContainer(bytes: Buffer) {
    const { Input, BlobSource, MP4 } = requireMedia('mediabunny');
    const buffer = Uint8Array.from(bytes);
    const input = new Input({ source: new BlobSource(new Blob([buffer.buffer])), formats: [MP4] });
    try {
      const [duration, video, audio] = await Promise.all([
        input.computeDuration(),
        input.getPrimaryVideoTrack(),
        input.getPrimaryAudioTrack(),
      ]);
      if (!video) throw new Error('SIMULATION_VIDEO_TRACK_MISSING');
      return VideoMetadata.parse({
        width: video.displayWidth,
        height: video.displayHeight,
        durationMs: Math.round(duration * 1000),
        hasAudio: Boolean(audio),
      });
    } finally {
      input.dispose();
    }
  }
  async function directory(folder: 'received' | 'archive') {
    const ownedHome = await realpath(home);
    const target = path.join(ownedHome, 'simulation-' + folder);
    await mkdir(target, { recursive: true });
    if ((await realpath(target)) !== target) throw new Error('SIMULATION_STORAGE_WRONG_ROOT');
    return target;
  }
  async function fileFor(result: SimulationResult, folder: 'received' | 'archive', suffix: 'mp4' | 'json') {
    return path.join(await directory(folder), 'test-' + WorkspaceId.parse(result.attemptId) + '.' + suffix);
  }
  async function get(scope: Scope) {
    return ledger.call<SimulationResult | null>('simulationResult.get', scope);
  }
  async function saved(scope: Scope, sha256?: string) {
    const result = await get(scope);
    if (!result?.metadata) throw new Error('SIMULATION_FILE_NOT_SAVED');
    if (sha256 && sha256 !== result.sha256) throw new Error('SIMULATION_FILE_CHANGED');
    try {
      return { result, bytes: await verifyFile(await fileFor(result, 'received', 'mp4'), result) };
    } catch (error) {
      if (!missing(error)) throw error;
      if (result.archivedAt !== null) {
        try {
          return { result, bytes: await verifyFile(await fileFor(result, 'archive', 'mp4'), result) };
        } catch (archiveError) {
          if (!missing(archiveError)) throw archiveError;
        }
      }
      throw new Error('SIMULATION_FILE_MISSING');
    }
  }
  async function withBatch<T>(scope: Scope, operation: () => Promise<T>): Promise<T> {
    if (active.has(scope.batchId)) throw new Error('SIMULATION_RESULT_BUSY');
    active.add(scope.batchId);
    try {
      return await operation();
    } finally {
      active.delete(scope.batchId);
    }
  }
  return {
    async receive(raw: unknown) {
      const scope = BatchScope.parse(raw);
      return withBatch(scope, async () => {
        const detail = await ledger.call('describeBatch', { batchId: scope.batchId });
        if (detail.batch.projectId !== scope.projectId) throw new Error('BATCH_NOT_IN_PROJECT');
        const attempt = detail.attempt;
        if (
          !attempt?.providerTaskId ||
          attempt.provider !== 'fake' ||
          attempt.accountScope !== 'account-demo' ||
          attempt.region !== 'local'
        )
          throw new Error('SIMULATION_ORIGINAL_RECEIPT_REQUIRED');
        let result = await get(scope);
        if (!result) {
          const status = await transport.request('GET', '/tasks/' + WorkspaceId.parse(attempt.providerTaskId), undefined, 10000);
          if (status.status !== 200) throw new Error('SIMULATION_STATUS_UNAVAILABLE');
          const receipt = SimulationReceipt.parse(status.body);
          result = await ledger.call<SimulationResult>('simulationResult.observe', {
            ...scope,
            receipt,
            title: detail.plan?.title ?? '本地模拟测试片',
          });
        }
        const file = await fileFor(result, 'received', 'mp4');
        let bytes: Buffer;
        let wasMissing = false;
        try {
          bytes = await verifyFile(file, result);
        } catch (error) {
          if (!missing(error)) throw error;
          wasMissing = true;
          bytes = await download(transport, result);
        }
        const metadata = result.metadata ?? (await inspectContainer(bytes));
        if (wasMissing) await publish(file, bytes);
        return ledger.call<SimulationResult>('simulationResult.markSaved', { ...scope, sha256: result.sha256, metadata });
      });
    },
    async preview(raw: unknown) {
      const request = ArchiveSimulationResult.parse(raw);
      const { bytes } = await saved(request, request.sha256);
      return { base64: bytes.toString('base64'), mime: 'video/mp4' };
    },
    async review(raw: unknown) {
      const input = ReviewSimulationResult.parse(raw);
      return withBatch(input, async () => {
        await saved(input, input.sha256);
        return ledger.call<SimulationResult>('simulationResult.review', input);
      });
    },
    async archive(raw: unknown) {
      const input = ArchiveSimulationResult.parse(raw);
      return withBatch(input, async () => {
        const { result, bytes } = await saved(input, input.sha256);
        if (result.review !== 'PASSED') throw new Error('SIMULATION_MANUAL_REVIEW_REQUIRED');
        const file = await fileFor(result, 'archive', 'mp4');
        const manifest = await fileFor(result, 'archive', 'json');
        const summary = {
          kind: 'local-simulation',
          title: result.title,
          projectId: result.projectId,
          batchId: result.batchId,
          attemptId: result.attemptId,
          taskId: result.taskId,
          sha256: result.sha256,
          bytes: result.bytes,
          file: path.basename(file),
          metadata: result.metadata,
          reviewedAt: result.reviewedAt,
        };
        await publish(file, bytes);
        await publish(manifest, Buffer.from(JSON.stringify(summary, null, 2) + '\n'));
        const receipt = await ledger.call<SimulationResult>('simulationResult.markArchived', input);
        return { ...receipt, file, manifest };
      });
    },
  };
}
