import type { ProductionPlan } from './production-plan.js';
import { z } from 'zod';

export const WorkspaceId = z
  .string()
  .min(1)
  .max(128)
  .regex(/^[a-zA-Z0-9_-]+$/);
export const ProjectInput = z.object({ name: z.string().trim().min(1).max(80) }).strict();
export const ChatScope = z.object({ projectId: WorkspaceId, id: WorkspaceId }).strict();
export const NewChatInput = z.object({ projectId: WorkspaceId }).strict();
export const ChatInput = ChatScope.extend({ text: z.string().trim().min(1).max(12000) }).strict();
export const DraftInput = ChatScope.extend({ text: z.string().max(12000) }).strict();
export const BatchScope = z.object({ projectId: WorkspaceId, batchId: WorkspaceId }).strict();
export const BindBatchInput = ChatScope.extend({
  batchId: WorkspaceId.nullable(),
  expectedRevision: z.number().int().nonnegative(),
}).strict();
export const DemoDraftInput = z.object({ projectId: WorkspaceId, sourceEventId: WorkspaceId }).strict();

export type Project = { id: string; name: string; createdAt: number; updatedAt: number };
export type ChatSummary = {
  id: string;
  projectId: string;
  sessionId: string;
  title: string;
  bindingRevision: number;
  boundBatchId: string | null;
  updatedAt: number;
};
export type ChatMessage = { id: string; role: 'user' | 'assistant'; text: string; pending: boolean; createdAt: number };
export type ToolTrace = {
  id: string;
  assistantId: string;
  tool: string;
  status: 'RUNNING' | 'SUCCEEDED' | 'FAILED' | 'INTERRUPTED';
  label: string;
  sourceSha256: string | null;
  code: string | null;
  startedAt: number;
  completedAt: number | null;
};
export type WorkspaceChat = ChatSummary & {
  draft: string;
  messages: ChatMessage[];
  toolTraces?: ToolTrace[];
  productionPlans?: ProductionPlan[];
};
