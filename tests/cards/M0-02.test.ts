import { test, expect } from 'vitest';
import { randomUUID } from 'node:crypto';
import { parseCommand, ResourceRef, assertAgentTool, parseJsonBody } from '../../packages/contracts/src/command.js';
import { EventCursor } from '../../packages/contracts/src/events.js';
import { canonical, reviewHash, quoteHash } from '../../packages/domain/src/hash.js';
import { review } from '../helpers.js';
const command = {
  protocol: 'LumiDesign/v1',
  commandId: randomUUID(),
  projectId: 'p',
  chatId: 'c',
  batchId: 'b',
  expectedRevision: 0,
  leaseEpoch: 1,
  type: 'RequestGeneration',
  payload: { reviewId: 'r', quoteId: 'q' },
};
test('strict protocol rejects unknown version/fields and forged authority', () => {
  expect(() => parseCommand(command)).not.toThrow();
  for (const mutation of [
    { protocol: 'v2' },
    { origin: 'trusted-ui' },
    { approved: true },
    { payload: { ...command.payload, approved: true } },
  ])
    expect(() => parseCommand({ ...command, ...mutation })).toThrow();
});
test('resource cannot be an arbitrary path or inline bytes', () => {
  expect(() => ResourceRef.parse({ filePath: 'private-file', base64: 'anything' })).toThrow();
});
test('model cannot invoke approval, shell, http or installation', () => {
  for (const t of ['RecordUserApproval', 'shell', 'http', 'install', 'OpsReleaseReservation'])
    expect(() => assertAgentTool(t)).toThrow('TOOL_DENIED');
  expect(() => assertAgentTool('lumi_batch_query')).not.toThrow();
});
test('event duplicate is harmless but gap and conflicting sequence fail', () => {
  const c = new EventCursor();
  const e = {
    protocol: 'LumiDesign/v1',
    eventId: randomUUID(),
    sequence: 1,
    projectId: 'p',
    aggregateId: 'b',
    aggregateRevision: 0,
    type: 'batch.created',
    payload: {},
  };
  expect(c.apply(e)).toBe('applied');
  expect(c.apply(e)).toBe('duplicate');
  expect(() => c.apply({ ...e, eventId: randomUUID() })).toThrow('EVENT_CONFLICT');
  expect(() => c.apply({ ...e, sequence: 3 })).toThrow('EVENT_GAP');
});
test('semantic hash preserves reference order and normalizes Unicode', () => {
  const r = review();
  expect(canonical({ b: 'e\u0301', a: 1 })).toBe(canonical({ a: 1, b: 'é' }));
  expect(reviewHash(r)).not.toBe(reviewHash({ ...r, prompt: r.prompt + '改变' }));
  expect(() => reviewHash({ ...r, scheduledDate: 'tomorrow' } as never)).toThrow();
  expect(canonical(['a', 'b'])).not.toBe(canonical(['b', 'a']));
  expect(() => canonical(0.1)).toThrow();
});
test('metadata above 64 KiB accepted while oversized body fails explicitly', () => {
  expect(parseJsonBody(Buffer.from(JSON.stringify({ text: 'a'.repeat(80000) })))).toBeTruthy();
  expect(() => parseJsonBody(Buffer.alloc(1024 * 1024 + 1))).toThrow('PAYLOAD_TOO_LARGE');
});
