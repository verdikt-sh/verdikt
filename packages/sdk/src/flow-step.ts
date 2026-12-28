import { z } from "zod";

import { flowSourceSchema, problemPlaceSchema } from "./flow-local.js";
import {
  agentNameSchema,
  runStatusSchema,
  stepStatusSchema,
  subStepSchema,
  transitionSchema,
} from "./flow-run-step.js";
import { effortSchema } from "./preference.contract.js";
import { scriptDiffSchema, stepOutputSchema } from "./script.contract.js";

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
    "tool",
    "unknown",
  ]),
  next: z.array(flowStepEdgeSchema),
  skill: z.string(),
  args: z.string().nullable(),
  takesLaunchText: z.boolean(),
  description: z.string().nullable(),
  transition: transitionSchema,
  agent: agentNameSchema.nullable(),
  model: z.string().nullable(),
  effort: effortSchema.nullable(),
  problem: z.string().nullable(),
  place: problemPlaceSchema.nullable(),
  with: z.record(z.string(), z.string()).nullable(),
  arguments: z.array(z.string()).nullable(),
  tools: z.array(z.string()),
  confirm: z.boolean(),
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
  trustTools: z.enum(["added", "removed"]).nullable(),
  steps: z.array(changedStepSchema),
  count: z.strictObject({
    added: z.number().int().nonnegative(),
    changed: z.number().int().nonnegative(),
    removed: z.number().int().nonnegative(),
    linksChanged: z.number().int().nonnegative(),
  }),
});

export const flowChangesInputSchema = z.object({
  id: z.string().min(1),
  taskId: z.uuid().nullable(),
});

export const flowChangesSchema = z.strictObject({
  baseRef: z.string().nullable(),
  base: flowComparisonSchema.nullable(),
  sinceRequest: flowComparisonSchema.nullable(),
});

export const flowChangesReadSchema = flowChangesSchema.nullable();

export const stepAttemptSchema = z.strictObject({
  attempt: z.number().int().nonnegative(),
  sessionId: z.string().nullable(),
  status: runStatusSchema.nullable(),
  failure: z.string().nullable(),
  exitCode: z.number().int().nullable(),
  signal: z.string().nullable(),
  startedAt: z.string(),
  endedAt: z.string().nullable(),
});

export const stepRunSchema = subStepSchema.extend({
  outputs: z.array(stepOutputSchema),
  answer: z.string().nullable(),
  startedAt: z.string(),
  endedAt: z.string().nullable(),
  attempts: z.array(stepAttemptSchema),
});

export const stepEdgeSchema = z.strictObject({
  answer: z.string().nullable(),
  to: z.string().nullable(),
  taken: z.boolean(),
});

export const stepWithRunsSchema = z.strictObject({
  id: z.string(),
  kind: z.enum([
    "skill",
    "script",
    "ask",
    "choose",
    "merge",
    "flow",
    "workflow",
    "tool",
  ]),
  does: z.string(),
  next: z.array(stepEdgeSchema),
  status: stepStatusSchema,
  session: z.enum(["new", "reuse", "fork"]).nullable(),
  max: z.number().int().nonnegative().nullable(),
  stepRuns: z.array(stepRunSchema),
  agent: agentNameSchema.nullable(),
});

export const stepsOfRunSchema = z.strictObject({
  startedAt: z.string(),
  source: flowSourceSchema.nullable(),
  inputs: z.array(z.strictObject({ name: z.string(), value: z.string() })),
  steps: z.array(stepWithRunsSchema),
});

export const stepsOfRunReadSchema = stepsOfRunSchema.nullable();

export type ChangedStep = z.infer<typeof changedStepSchema>;
export type ChangedEdge = z.infer<typeof changedEdgeSchema>;

export type FlowChangesInput = z.infer<typeof flowChangesInputSchema>;
