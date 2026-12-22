import { z } from 'zod';
import { fishingStoryIds } from './project-library.js';
import { sha } from './command.js';
import { ChatScope } from './workspace.js';

export const ProductionPlanInput = z.strictObject({
  storyId: z.enum(['tool-replace', 'door-reveal', 'milk-tea-prank', 'mischief', 'giant-chase', 'guga-singing', ...fishingStoryIds]),
  title: z.string().trim().min(1).max(80),
  branch: z.string().trim().min(1).max(600),
  prompt: z.string().trim().min(1).max(12000),
  durationSeconds: z.number().int().min(5).max(15),
  aspectRatio: z.enum(['9:16', '16:9', '1:1']),
  checks: z
    .array(
      z.strictObject({
        finding: z.string().trim().min(1).max(400),
        correction: z.string().trim().min(1).max(400),
        verification: z.string().trim().min(1).max(400),
      }),
    )
    .min(1)
    .max(8),
});
export const PlanSource = z.strictObject({
  id: z.string().min(1).max(128),
  kind: z.enum(['story', 'rules', 'image']),
  title: z.string().min(1).max(120),
  version: z.string().min(1).max(128),
  sha256: sha,
});
export const ConfirmProductionPlan = ChatScope.extend({
  planId: z.uuid(),
  planHash: sha,
  expectedBindingRevision: z.number().int().nonnegative(),
}).strict();
export type ProductionPlanInput = z.infer<typeof ProductionPlanInput>;
export type PlanSource = z.infer<typeof PlanSource>;
export type ProductionPlan = ProductionPlanInput & {
  id: string;
  assistantId: string;
  sourceMessageId: string;
  brief: string;
  sources: PlanSource[];
  planHash: string;
  batchId: string | null;
};
