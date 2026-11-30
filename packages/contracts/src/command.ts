import { z } from 'zod';
export const id = z
  .string()
  .min(1)
  .max(200)
  .regex(/^[\p{L}\p{N}_.:-]+$/u);
export const sha = z.string().regex(/^[0-9a-f]{64}$/);
export const ResourceRef = z.strictObject({
  resourceId: id,
  assetId: id,
  version: z.number().int().positive(),
  sha256: sha,
  mediaKind: z.enum(['text', 'image', 'video', 'audio', 'document']),
  grantId: id,
});
export const Route = z.strictObject({ provider: id, accountScope: id, quotaPool: id, region: id, model: id });
export const Review = z.strictObject({
  reviewId: id,
  projectId: id,
  batchId: id,
  creativeUnitId: id,
  prompt: z.string().min(1).max(120000),
  resources: z.array(ResourceRef).max(256),
  route: Route,
  durationSeconds: z.number().int().positive().max(300),
  aspectRatio: z.enum(['9:16', '16:9', '1:1']),
  quantity: z.literal(1),
});
export type Review = z.infer<typeof Review>;
export const Money = z.strictObject({
  atoms: z.string().regex(/^(0|[1-9]\d{0,29})$/),
  scale: z.number().int().min(0).max(9),
  currency: z.string().regex(/^[A-Z]{3}$/),
});
export type Money = z.infer<typeof Money>;
export const Quote = z.strictObject({
  quoteId: id,
  quoteRequestId: id,
  reviewHash: sha,
  accountScope: id,
  exactness: z.enum(['exact', 'estimate', 'unavailable']),
  amount: Money,
  pricingVersion: id,
  unit: z.literal('per-video'),
  expiresAt: z.number().int().positive(),
});
export type Quote = z.infer<typeof Quote>;
const base = {
  protocol: z.literal('LumiDesign/v1'),
  commandId: z.uuid(),
  projectId: id,
  chatId: id,
  batchId: id,
  expectedRevision: z.number().int().nonnegative(),
  leaseEpoch: z.number().int().nonnegative(),
};
export const Command = z.discriminatedUnion('type', [
  z.strictObject({
    ...base,
    type: z.literal('RequestQuote'),
    payload: z.strictObject({ reviewId: id, reviewRevision: z.number().int().nonnegative() }),
  }),
  z.strictObject({ ...base, type: z.literal('RequestGeneration'), payload: z.strictObject({ reviewId: id, quoteId: id }) }),
  z.strictObject({
    ...base,
    type: z.literal('QueryBatch'),
    payload: z.strictObject({ cursor: z.number().int().nonnegative().optional() }),
  }),
  z.strictObject({
    ...base,
    type: z.literal('ResolveContinuation'),
    payload: z.strictObject({ sourceEventId: id, explicitRefs: z.array(id).max(100) }),
  }),
]);
export type Command = z.infer<typeof Command>;
export const agentTools = Object.freeze([
  'lumi_project_read',
  'lumi_context_read',
  'lumi_assets_search',
  'lumi_story_draft',
  'lumi_batch_prepare',
  'lumi_quote_request',
  'lumi_generation_request',
  'lumi_batch_query',
  'lumi_media_command',
  'lumi_recovery_inspect',
] as const);
export function assertAgentTool(tool: string): void {
  if (!(agentTools as readonly string[]).includes(tool)) throw new Error('TOOL_DENIED');
}
export function parseCommand(raw: unknown): Command {
  return Command.parse(raw);
}
export function parseJsonBody(bytes: Buffer, limit = 1024 * 1024): unknown {
  if (bytes.length > limit) throw new Error('PAYLOAD_TOO_LARGE: use paginated resource references');
  return JSON.parse(bytes.toString('utf8')) as unknown;
}
