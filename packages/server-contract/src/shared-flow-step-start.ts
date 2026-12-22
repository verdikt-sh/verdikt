import { z } from "zod";

export const FLOW_STEP_STARTS_LARGEST_BATCH = 500;

export const sharedFlowStepStartSchema = z.object({
  id: z.uuid(),
  at: z.iso.datetime(),
  flow: z.string().min(1).max(256),
  flowLevel: z.string().min(1).max(64),
  run: z.string().min(1).max(64),
  task: z.string().max(64),
  step: z.number().int().min(0),
  steps: z.number().int().min(1),
  repo: z.string().max(256).nullable(),
});

export type SharedFlowStepStart = z.infer<typeof sharedFlowStepStartSchema>;

const PERSONAL_FLOW_LEVEL = "personal";

export function isPersonalFlowStepStart({
  flowLevel,
}: Pick<SharedFlowStepStart, "flowLevel">): boolean {
  return flowLevel === PERSONAL_FLOW_LEVEL;
}
