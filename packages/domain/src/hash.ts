import { createHash, createHmac, timingSafeEqual } from 'node:crypto';
import { Review, Quote } from '../../contracts/src/command.js';
export function canonical(value: unknown): string {
  if (value === null) return 'null';
  if (typeof value === 'string') return JSON.stringify(value.normalize('NFC'));
  if (typeof value === 'number') {
    if (!Number.isSafeInteger(value)) throw new Error('CANONICAL_INTEGER_REQUIRED');
    return String(value);
  }
  if (typeof value === 'boolean') return String(value);
  if (Array.isArray(value)) return '[' + value.map(canonical).join(',') + ']';
  if (typeof value === 'object') {
    const record = value as Record<string, unknown>;
    const keys = Object.keys(record).sort();
    const normalized = keys.map((k) => k.normalize('NFC'));
    if (new Set(normalized).size !== keys.length) throw new Error('CANONICAL_KEY_COLLISION');
    return '{' + keys.map((k) => canonical(k) + ':' + canonical(record[k])).join(',') + '}';
  }
  throw new Error('CANONICAL_VALUE_INVALID');
}
export function hash(domain: string, value: unknown): string {
  return createHash('sha256')
    .update(domain + '\0' + canonical(value))
    .digest('hex');
}
export function reviewHash(input: Review): string {
  const r = Review.parse(input);
  return hash('lumi.review.v1', r);
}
export function quoteHash(input: Quote): string {
  return hash('lumi.quote.v1', Quote.parse(input));
}
export function approvalHash(review: string, quote: string, expiresAt: number): string {
  return hash('lumi.approval.v1', { reviewHash: review, quoteHash: quote, expiresAt });
}
export function signProof(key: string, nonce: string, snapshotHash: string): string {
  return createHmac('sha256', key).update(canonical({ nonce, snapshotHash })).digest('hex');
}
export function verifyProof(key: string, nonce: string, snapshotHash: string, proof: string): boolean {
  const expected = Buffer.from(signProof(key, nonce, snapshotHash), 'hex');
  if (!/^[0-9a-f]{64}$/.test(proof)) return false;
  return timingSafeEqual(expected, Buffer.from(proof, 'hex'));
}
