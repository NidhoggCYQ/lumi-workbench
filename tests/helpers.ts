import { mkdtempSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { randomBytes, randomUUID } from 'node:crypto';
import { Ledger } from '../services/workflow/src/db/client.js';
import { Review, type Quote } from '../packages/contracts/src/command.js';
import { reviewHash, signProof } from '../packages/domain/src/hash.js';
const config = JSON.parse(readFileSync(new URL('../.local/dev-paths.json', import.meta.url), 'utf8')) as { cacheRoot: string };
export const cacheRoot = config.cacheRoot;
export const workerFile = path.join(cacheRoot, 'build/db-worker.cjs');
export const childFile = path.join(cacheRoot, 'build/crash-child.cjs');
export const clock = Date.UTC(2026, 10, 20, 12);
export function fixture() {
  const dir = mkdtempSync(path.join(process.env.LUMI_TEST_ROOT ?? path.join(cacheRoot, 'profiles'), 'case-'));
  return { dir, path: path.join(dir, 'ledger.sqlite'), key: randomBytes(32).toString('hex') };
}
export function review(suffix = randomUUID()): Review {
  return {
    reviewId: 'rv-' + suffix,
    projectId: 'project-demo',
    batchId: 'batch-' + suffix,
    creativeUnitId: 'unit-' + suffix,
    prompt: '本地测试：咕嘎和筋肉狗完成工具替换。',
    resources: [],
    route: { provider: 'fake', accountScope: 'account-demo', quotaPool: 'parent-account-demo', region: 'local', model: 'fake-video' },
    durationSeconds: 15,
    aspectRatio: '9:16',
    quantity: 1,
  };
}
export async function prepared(ledger: Ledger, key: string, r = review(), trusted = true) {
  await ledger.call('create', { review: r, sourceEventId: 'source-' + r.batchId });
  const lease = await ledger.call('lease', { batchId: r.batchId, holder: 'chat-demo', now: clock });
  const quote: Quote = {
    quoteId: 'q-' + r.batchId,
    quoteRequestId: 'qr-' + r.batchId,
    reviewHash: reviewHash(r),
    accountScope: r.route.accountScope,
    exactness: 'exact',
    amount: { atoms: '450', scale: 2, currency: 'CNY' },
    pricingVersion: 'fake-price-v1',
    unit: 'per-video',
    expiresAt: clock + 3600000,
  };
  await ledger.call('requestQuote', { batchId: r.batchId, quoteRequestId: quote.quoteRequestId });
  await ledger.call('receiveQuote', { quote, now: clock });
  if (trusted) {
    const ch = await ledger.call('challenge', { batchId: r.batchId, quoteId: quote.quoteId, now: clock });
    await ledger.call('approve', {
      nonce: ch.nonce,
      snapshotHash: ch.snapshotHash,
      proof: signProof(key, ch.nonce, ch.snapshotHash),
      now: clock,
    });
  }
  await ledger.call('dispatcher', { running: true });
  return {
    batchId: r.batchId,
    attemptId: 'attempt-' + r.batchId,
    intentId: 'intent-' + r.batchId,
    holder: 'chat-demo',
    epoch: lease.epoch as number,
    now: clock,
  };
}
