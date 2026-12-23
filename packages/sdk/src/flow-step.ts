import { z } from "zod";

import { problemPlaceSchema } from "./flow-local.js";
import { transitionSchema } from "./flow-run-step.js";
import { effortSchema } from "./preference.contract.js";
import { scriptDiffSchema } from "./script.contract.js";

export const flowStepEdgeSchema = z.strictObject({
  answer: z.string().nullable(),
  to: z.string().nullable(),
});

export const flowStepSchema = z.strictObject({
  id: z.string(),
  kind: z.enum([
    "skill",
    "script",
    "ask",
    "choose",
    "merge",
    "flow",
    "workflow",
    "unknown",
  ]),
  next: z.array(flowStepEdgeSchema),
  skill: z.string(),
  args: z.string().nullable(),
  takesLaunchText: z.boolean(),
  description: z.string().nullable(),
  transition: transitionSchema,
  model: z.string().nullable(),
  effort: effortSchema.nullable(),
  problem: z.string().nullable(),
  place: problemPlaceSchema.nullable(),
  variantStep: z.boolean(),
  listInput: z.string().nullable(),
});

const stepChangeSchema = z.enum(["same", "added", "changed", "removed"]);

export const changedEdgeSchema = flowStepEdgeSchema.extend({
  change: z.enum(["same", "added", "removed"]),
});

export const changedStepSchema = flowStepSchema.extend({
  change: stepChangeSchema,
  linkChanged: z.boolean(),
  next: z.array(changedEdgeSchema),
  diff: scriptDiffSchema,
});

export const flowComparisonSchema = z.strictObject({
  steps: z.array(changedStepSchema),
  count: z.strictObject({
    added: z.number().int().nonnegative(),
    changed: z.number().int().nonnegative(),
    removed: z.number().int().nonnegative(),
    linksChanged: z.number().int().nonnegative(),
  }),
});

export const lastFlowChangeSchema = z.strictObject({
  taskId: z.string(),
  sessionId: z.string(),
  askedAt: z.iso.datetime(),
  comparison: flowComparisonSchema.nullable(),
});

export const flowChangesSchema = z.strictObject({
  baseRef: z.string().nullable(),
  base: flowComparisonSchema.nullable(),
  lastChange: lastFlowChangeSchema.nullable(),
});

export const flowChangesReadSchema = flowChangesSchema.nullable();
