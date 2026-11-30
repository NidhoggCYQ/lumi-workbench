import { z } from 'zod';
import { WorkspaceId } from './workspace.js';
const NodeId = z
  .string()
  .min(1)
  .max(200)
  .regex(/^[a-zA-Z0-9:_-]+$/);
const Frame = z
  .object({
    x: z.number().int().min(-1000000).max(1000000),
    y: z.number().int().min(-1000000).max(1000000),
    w: z.number().int().min(80).max(4000),
    h: z.number().int().min(80).max(4000),
  })
  .strict();
const Operation = z.discriminatedUnion('type', [
  z
    .object({
      type: z.literal('createDraftNode'),
      nodeId: NodeId,
      title: z.string().min(1).max(120),
      prompt: z.string().max(12000),
      frame: Frame,
    })
    .strict(),
  z.object({ type: z.literal('moveNode'), nodeId: NodeId, frame: Frame }).strict(),
  z.object({ type: z.literal('connectNodes'), nodeId: NodeId, sourceNodeIds: z.array(NodeId).max(20) }).strict(),
  z.object({ type: z.literal('renameNode'), nodeId: NodeId, title: z.string().min(1).max(120) }).strict(),
  z.object({ type: z.literal('removeNode'), nodeId: NodeId }).strict(),
]);
// Authority is bound by the host, never supplied by a model or recovered text.
export const MediaAgentCommand = z
  .object({
    documentId: WorkspaceId,
    operationId: z.string().uuid(),
    expectedRevision: z.number().int().positive(),
    operations: z.array(Operation).min(1).max(100),
  })
  .strict();
