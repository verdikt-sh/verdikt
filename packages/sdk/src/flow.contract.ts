import { eventIterator, oc } from "@orpc/contract";
import { z } from "zod";

import { effortSchema } from "./preference.contract.js";

export const flowLevelSchema = z.enum(["organisation", "project", "personal"]);

export const transitionSchema = z.enum(["goes-on", "waits"]);

export const flowPermissionSchema = z.enum([
  "default",
  "ask",
  "accept-edits",
  "auto",
  "full-access",
]);

export const listFlowsInputSchema = z.object({ repoId: z.uuid() });

export const flowSummarySchema = z.strictObject({
  id: z.string(),
  token: z.string(),
  name: z.string(),
  description: z.string().nullable(),
  level: flowLevelSchema,
  repoPath: z.string().nullable(),
  stepCount: z.number().int().nonnegative(),
  launchable: z.boolean(),
  problem: z.string().nullable(),
  draft: z.boolean(),
});

export const flowListSchema = z.strictObject({
  flows: z.array(flowSummarySchema),
});

export const flowRunInputSchema = z.object({ sessionId: z.uuid() });

export const nextStepInputSchema = z.object({
  sessionId: z.uuid(),
  fromStep: z.number().int().min(0),
});

export const flowRunStepSchema = z.strictObject({
  skill: z.string(),
  args: z.string().nullable(),
  prompt: z.string(),
  transition: transitionSchema,
});

export const runStatusSchema = z.enum([
  "running",
  "suspended",
  "waiting",
  "failed",
  "success",
  "canceled",
  "interrupted",
]);

export const flowRunSchema = z.strictObject({
  runId: z.string(),
  status: runStatusSchema,
  flowName: z.string(),
  steps: z.array(flowRunStepSchema),
  stepIndex: z.number().int().nonnegative(),
  done: z.boolean(),
  nextSessionId: z.string().nullable(),
});

export const flowRunReadSchema = flowRunSchema.nullable();

export const flowRunChangeSchema = z.strictObject({
  sessionId: z.string(),
  stepStartWaiting: z.boolean(),
});

export const flowFileExtensionSchema = z.enum([".yaml", ".yml"]);

export const flowEntrySchema = flowSummarySchema.extend({
  chain: z.array(z.string()),
  extension: flowFileExtensionSchema,
});

export const flowGroupSchema = z.strictObject({
  kind: flowLevelSchema,
  repoPath: z.string().nullable(),
  label: z.string(),
  path: z.string(),
  flows: z.array(flowEntrySchema),
});

export const flowGroupsSchema = z.strictObject({
  groups: z.array(flowGroupSchema),
});

export const flowIdInputSchema = z.object({ id: z.string().min(1) });

export const flowDefaultsSchema = z.strictObject({
  model: z.string().nullable(),
  effort: effortSchema.nullable(),
  permissions: flowPermissionSchema.nullable(),
});

export const flowStepSchema = z.strictObject({
  skill: z.string(),
  args: z.string().nullable(),
  description: z.string().nullable(),
  transition: transitionSchema,
  model: z.string().nullable(),
  effort: effortSchema.nullable(),
  problem: z.string().nullable(),
});

export const sourceLineSchema = z.strictObject({
  number: z.number().int().positive(),
  text: z.string(),
  mark: z
    .strictObject({
      start: z.number().int().nonnegative(),
      end: z.number().int().nonnegative(),
    })
    .nullable(),
});

export const problemPlaceSchema = z.strictObject({
  line: z.number().int().positive(),
  column: z.number().int().positive().nullable(),
  excerpt: z.array(sourceLineSchema),
});

export const flowProblemDetailSchema = z.strictObject({
  reason: z.string(),
  files: z.array(z.string()).min(1),
  place: problemPlaceSchema.nullable(),
});

export const flowSourceSchema = z.discriminatedUnion("kind", [
  z.strictObject({
    kind: z.literal("base"),
    ref: z.string(),
    commit: z.string(),
  }),
  z.strictObject({ kind: z.literal("working-tree") }),
]);

export const flowDetailSchema = flowSummarySchema.extend({
  editUrl: z.url().nullable(),
  source: flowSourceSchema.nullable(),
  label: z.string(),
  path: z.string(),
  defaults: flowDefaultsSchema,
  steps: z.array(flowStepSchema),
  problemDetail: flowProblemDetailSchema.nullable(),
});

export const flowDetailReadSchema = flowDetailSchema.nullable();

export const flowOpenedSchema = z.strictObject({
  name: z.string(),
  shown: z.string(),
});

export const flowCatalogChangeSchema = z.strictObject({});

export const flowContract = {
  list: oc.input(listFlowsInputSchema).output(flowListSchema),
  run: oc.input(flowRunInputSchema).output(flowRunReadSchema),
  next: oc.input(nextStepInputSchema).output(flowRunSchema),
  watchRuns: oc.output(eventIterator(flowRunChangeSchema)),
  groups: oc.output(flowGroupsSchema),
  get: oc.input(flowIdInputSchema).output(flowDetailReadSchema),
  open: oc.input(flowIdInputSchema).output(flowOpenedSchema),
  watchCatalog: oc.output(eventIterator(flowCatalogChangeSchema)),
};

export type ListFlowsInput = z.infer<typeof listFlowsInputSchema>;
export type FlowSummary = z.infer<typeof flowSummarySchema>;
export type FlowList = z.infer<typeof flowListSchema>;
export type FlowRunInput = z.infer<typeof flowRunInputSchema>;
export type NextStepInput = z.infer<typeof nextStepInputSchema>;
export type RunStatus = z.infer<typeof runStatusSchema>;
export type FlowRun = z.infer<typeof flowRunSchema>;
export type FlowRunStep = z.infer<typeof flowRunStepSchema>;
export type FlowRunRead = z.infer<typeof flowRunReadSchema>;
export type FlowRunChange = z.infer<typeof flowRunChangeSchema>;
export type FlowEntry = z.infer<typeof flowEntrySchema>;
export type FlowGroups = z.infer<typeof flowGroupsSchema>;
export type FlowGroup = z.infer<typeof flowGroupSchema>;
export type FlowIdInput = z.infer<typeof flowIdInputSchema>;
export type FlowPermission = z.infer<typeof flowPermissionSchema>;
export type FlowDefaults = z.infer<typeof flowDefaultsSchema>;
export type FlowDetail = z.infer<typeof flowDetailSchema>;
export type FlowSource = z.infer<typeof flowSourceSchema>;
export type FlowDetailRead = z.infer<typeof flowDetailReadSchema>;
export type FlowStep = z.infer<typeof flowStepSchema>;
export type FlowFileExtension = z.infer<typeof flowFileExtensionSchema>;
export type SourceLine = z.infer<typeof sourceLineSchema>;
export type ProblemPlace = z.infer<typeof problemPlaceSchema>;
export type FlowProblemDetail = z.infer<typeof flowProblemDetailSchema>;
export type FlowOpened = z.infer<typeof flowOpenedSchema>;
export type FlowCatalogChange = z.infer<typeof flowCatalogChangeSchema>;
