import { z } from "zod";

import { budgetSchema } from "./flow-run-step.js";
import {
  effortSchema,
  modelSchema,
  permissionModeSchema,
} from "./preference.contract.js";
import { scriptDiffSchema } from "./script.contract.js";
import { PROMPT_MAX_LENGTH } from "./task-title.js";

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

export const launchFromSchema = z.enum(["base", "local"]).default("base");

export const localCopySchema = z.strictObject({
  files: z.number().int().positive(),
  only: z.boolean(),
});

export const localFileSchema = z.strictObject({
  path: z.string(),
  change: z.enum(["changed", "new", "deleted"]),
  diff: scriptDiffSchema.nullable(),
});

export const localChangesSchema = z.strictObject({
  files: z.array(localFileSchema),
  stepCount: z.number().int().nonnegative(),
  problem: z.string().nullable(),
  problemDetail: flowProblemDetailSchema.nullable(),
});

export const localDiscardedSchema = z.strictObject({
  restored: z.number().int().nonnegative(),
  deleted: z.number().int().nonnegative(),
});

export const flowOpenedSchema = z.strictObject({
  name: z.string(),
  shown: z.string(),
});

export const flowFileCreatedSchema = z.strictObject({
  id: z.string(),
  opened: flowOpenedSchema,
});

export const newFlowLevelSchema = z.enum(["project", "personal"]);

export const flowNameSchema = z.string().trim().min(1).max(64);

export const createFlowFileInputSchema = z.object({
  repoId: z.uuid(),
  level: newFlowLevelSchema,
  name: flowNameSchema,
});

export const newFlowSchema = z.strictObject({
  id: z.string(),
  name: z.string(),
  path: z.string(),
  request: z.string().nullable(),
  taskId: z.string().nullable(),
  sessionId: z.string().nullable(),
});

export const newFlowReadSchema = newFlowSchema.nullable();

export const filledInputsSchema = z
  .record(z.string().min(1), z.string().max(PROMPT_MAX_LENGTH))
  .nullable()
  .default(null);

export const prepareFlowInputSchema = z.object({
  repoId: z.uuid(),
  prompt: z.string().trim().min(1).max(PROMPT_MAX_LENGTH),
  inputs: filledInputsSchema,
  from: launchFromSchema,
  model: modelSchema,
  effort: effortSchema,
  permissionMode: permissionModeSchema,
  fastMode: z.boolean(),
});

export const runAgainTargetSchema = z.object({
  runId: z.string().min(1),
  from: launchFromSchema,
});

const itemValueSchema = z.union([
  z.string(),
  z.record(z.string(), z.unknown()),
]);

export const listedItemSchema = z.strictObject({
  value: itemValueSchema,
  label: z.string(),
  budget: budgetSchema.nullable(),
});

export const checkedVariantSchema = z.object({
  value: itemValueSchema,
  checked: z.boolean(),
});

export const abAgainSchema = z.object({
  from: z.string().min(1),
  goal: z.string(),
  variants: z.array(checkedVariantSchema).min(1),
});

export const runAgainInputSchema = runAgainTargetSchema.extend({
  ab: abAgainSchema.nullable(),
});

const againReasonSchema = z.enum([
  "unchanged",
  "changed",
  "new",
  "unfinished",
  "conversation",
  "after",
]);

const againRowSchema = z.strictObject({
  stepId: z.string(),
  kept: z.boolean(),
  reason: againReasonSchema,
});

const abVariantSchema = z.strictObject({
  value: itemValueSchema,
  label: z.string(),
  ran: z.boolean(),
});

export const abAgainViewSchema = z.strictObject({
  stepId: z.string(),
  input: z.string(),
  starts: z.array(z.string()),
  variants: z.array(abVariantSchema),
  goal: z.string(),
});

export const runAgainViewSchema = z.strictObject({
  runId: z.string(),
  flowId: z.string(),
  flowName: z.string(),
  number: z.number().int().positive(),
  commitBefore: z.string().nullable(),
  commitAfter: z.string().nullable(),
  refused: z.string().nullable(),
  rows: z.array(againRowSchema),
  flowGone: z.boolean(),
  unchanged: z.boolean(),
  ab: abAgainViewSchema.nullable(),
});
