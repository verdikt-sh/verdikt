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
});

export const flowListSchema = z.strictObject({
  flows: z.array(flowSummarySchema),
});

export const flowRunInputSchema = z.object({ sessionId: z.uuid() });

export const nextStepInputSchema = z.object({
  sessionId: z.uuid(),
  fromStep: z.number().int().min(0),
});

export const flowRunSchema = z.strictObject({
  flowName: z.string(),
  steps: z.array(
    z.strictObject({
      skill: z.string(),
      transition: transitionSchema,
    }),
  ),
  stepIndex: z.number().int().nonnegative(),
  done: z.boolean(),
});

export const flowRunReadSchema = flowRunSchema.nullable();

export const flowRunChangeSchema = z.strictObject({
  sessionId: z.string(),
  stepStartWaiting: z.boolean(),
});

export const flowEntrySchema = flowSummarySchema.extend({
  chain: z.array(z.string()),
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
  description: z.string().nullable(),
  transition: transitionSchema,
  model: z.string().nullable(),
  effort: effortSchema.nullable(),
  problem: z.string().nullable(),
});

export const flowDetailSchema = flowSummarySchema.extend({
  editable: z.boolean(),
  editUrl: z.url().nullable(),
  label: z.string(),
  path: z.string(),
  defaults: flowDefaultsSchema,
  steps: z.array(flowStepSchema),
  allowedSkills: z.array(
    z.strictObject({ name: z.string(), description: z.string().nullable() }),
  ),
});

export const flowDetailReadSchema = flowDetailSchema.nullable();

export const stepIndexSchema = z.number().int().nonnegative();

export const modelNameSchema = z.string().trim().min(1).max(200);

export const flowEditSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("rename"), name: z.string().trim().min(1) }),
  z.object({
    kind: z.literal("describe"),
    description: z.string().max(1000).nullable(),
  }),
  z.object({
    kind: z.literal("setDefaults"),
    defaults: z.object({
      model: modelNameSchema.nullable().optional(),
      effort: effortSchema.nullable().optional(),
      permissions: flowPermissionSchema.nullable().optional(),
    }),
  }),
  z.object({ kind: z.literal("addStep"), skill: z.string().trim().min(1) }),
  z.object({
    kind: z.literal("setStep"),
    index: stepIndexSchema,
    model: modelNameSchema.nullable(),
    effort: effortSchema.nullable(),
  }),
  z.object({ kind: z.literal("removeStep"), index: stepIndexSchema }),
  z.object({
    kind: z.literal("setTransition"),
    index: stepIndexSchema,
    transition: transitionSchema,
  }),
]);

export const editFlowInputSchema = z.object({
  id: z.string().min(1),
  edit: flowEditSchema,
});

export const createdFlowSchema = z.strictObject({ id: z.string() });

export const flowCatalogChangeSchema = z.strictObject({});

export const flowContract = {
  list: oc.input(listFlowsInputSchema).output(flowListSchema),
  run: oc.input(flowRunInputSchema).output(flowRunReadSchema),
  next: oc.input(nextStepInputSchema).output(flowRunSchema),
  watchRuns: oc.output(eventIterator(flowRunChangeSchema)),
  groups: oc.output(flowGroupsSchema),
  get: oc.input(flowIdInputSchema).output(flowDetailReadSchema),
  create: oc.output(createdFlowSchema),
  edit: oc.input(editFlowInputSchema).output(flowDetailSchema),
  watchCatalog: oc.output(eventIterator(flowCatalogChangeSchema)),
};

export type ListFlowsInput = z.infer<typeof listFlowsInputSchema>;
export type FlowSummary = z.infer<typeof flowSummarySchema>;
export type FlowList = z.infer<typeof flowListSchema>;
export type FlowRunInput = z.infer<typeof flowRunInputSchema>;
export type NextStepInput = z.infer<typeof nextStepInputSchema>;
export type FlowRun = z.infer<typeof flowRunSchema>;
export type FlowRunRead = z.infer<typeof flowRunReadSchema>;
export type FlowRunChange = z.infer<typeof flowRunChangeSchema>;
export type FlowEntry = z.infer<typeof flowEntrySchema>;
export type FlowGroups = z.infer<typeof flowGroupsSchema>;
export type FlowGroup = z.infer<typeof flowGroupSchema>;
export type FlowIdInput = z.infer<typeof flowIdInputSchema>;
export type FlowPermission = z.infer<typeof flowPermissionSchema>;
export type FlowDefaults = z.infer<typeof flowDefaultsSchema>;
export type FlowDetail = z.infer<typeof flowDetailSchema>;
export type FlowDetailRead = z.infer<typeof flowDetailReadSchema>;
export type FlowStep = z.infer<typeof flowStepSchema>;
export type FlowEdit = z.infer<typeof flowEditSchema>;
export type EditFlowInput = z.infer<typeof editFlowInputSchema>;
export type CreatedFlow = z.infer<typeof createdFlowSchema>;
export type FlowCatalogChange = z.infer<typeof flowCatalogChangeSchema>;
