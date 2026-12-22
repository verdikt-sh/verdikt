import { z } from "zod";

export const transitionSchema = z.enum(["goes-on", "waits"]);

export const runStatusSchema = z.enum([
  "running",
  "suspended",
  "waiting",
  "failed",
  "success",
  "canceled",
  "interrupted",
]);

export const stepStatusSchema = z.union([
  runStatusSchema,
  z.literal("skipped"),
  z.null(),
]);

export const flowRunSkillStepSchema = z.strictObject({
  kind: z.literal("skill"),
  skill: z.string(),
  args: z.string().nullable(),
  prompt: z.string(),
  transition: transitionSchema,
  status: stepStatusSchema,
  round: z.number().int().nonnegative(),
});

export const flowRunScriptStepSchema = z.strictObject({
  kind: z.literal("script"),
  id: z.string(),
  path: z.string(),
  transition: z.literal("goes-on"),
  outputs: z.record(z.string(), z.string()),
  status: stepStatusSchema,
  round: z.number().int().nonnegative(),
});

export const flowRunAskStepSchema = z.strictObject({
  kind: z.literal("ask"),
  id: z.string(),
  question: z.string(),
  transition: z.literal("goes-on"),
  status: stepStatusSchema,
  round: z.number().int().nonnegative(),
});

export const flowRunChooseStepSchema = z.strictObject({
  kind: z.literal("choose"),
  id: z.string(),
  question: z.string().nullable(),
  transition: z.literal("goes-on"),
  status: stepStatusSchema,
  round: z.number().int().nonnegative(),
});

export const flowRunStepSchema = z.discriminatedUnion("kind", [
  flowRunSkillStepSchema,
  flowRunScriptStepSchema,
  flowRunAskStepSchema,
  flowRunChooseStepSchema,
]);

export const askFieldSchema = z.strictObject({
  name: z.string(),
  type: z.enum(["text", "choice"]),
  label: z.string().nullable(),
  required: z.boolean(),
  options: z.array(z.string()),
});

const notifySchema = z.strictObject({
  script: z.string(),
  failed: z.boolean(),
});

export const askSuspensionSchema = z.strictObject({
  kind: z.literal("ask"),
  question: z.string(),
  fields: z.array(askFieldSchema),
  buttons: z.array(z.string()),
  continues: z.boolean(),
  notify: notifySchema.nullable(),
});

export const approvalSuspensionSchema = z.strictObject({
  kind: z.literal("approval"),
  payload: z.string(),
  notify: notifySchema.nullable(),
});

const variantSchema = z.strictObject({
  label: z.string(),
  kind: z.enum(["skill", "script"]),
  minutes: z.number().int().nonnegative().nullable(),
  rank: z.number().int().positive().nullable(),
  score: z.number().nullable(),
  why: z.array(z.string()),
  dir: z.string().nullable(),
});

export const runItemSchema = z.strictObject({
  index: z.number().int().nonnegative(),
  count: z.number().int().positive(),
  label: z.string(),
});

export const budgetSchema = z.strictObject({
  minutes: z.number().int().positive().nullable(),
  tokens: z.number().int().positive().nullable(),
});

export const runVariantSchema = z.strictObject({
  label: z.string(),
  rank: z.number().int().positive(),
  status: runStatusSchema.nullable(),
  kept: z.enum(["kept", "not-kept"]).nullable(),
  skill: z.string().nullable(),
  model: z.string().nullable(),
  dir: z.string().nullable(),
  documents: z.string().nullable(),
  seq: z.number().int().nonnegative().nullable(),
  budget: budgetSchema.nullable(),
  budgetReached: z.boolean(),
  failure: z.string().nullable(),
});

export const choiceSuspensionSchema = z.strictObject({
  kind: z.literal("choice"),
  question: z.string().nullable(),
  variants: z.array(variantSchema),
  suggested: z.string().nullable(),
  reasons: z.array(z.string()),
  variantStep: z.boolean(),
  notify: notifySchema.nullable(),
});

export const suspensionSchema = z.discriminatedUnion("kind", [
  askSuspensionSchema,
  approvalSuspensionSchema,
  choiceSuspensionSchema,
]);

const answererKindSchema = z.enum(["person", "step", "script"]);

export const recordedAnswerSchema = z.strictObject({
  kind: answererKindSchema,
  by: z.string().nullable(),
  via: z.string().nullable(),
  note: z.string().nullable(),
  script: z.string().nullable(),
  choice: z.string().nullable(),
  at: z.iso.datetime(),
});

export const answerStopSchema = z.strictObject({
  kind: z.literal("answer"),
  answer: z.string().nullable(),
});

export const limitStopSchema = z.strictObject({
  kind: z.literal("limit"),
  max: z.number().int().nonnegative(),
  target: z.string(),
});

export const failedStopSchema = z.strictObject({
  kind: z.literal("failed"),
});

export const needsStopSchema = z.strictObject({
  kind: z.literal("needs"),
  steps: z.array(z.string()),
});

export const pausedStopSchema = z.strictObject({
  kind: z.literal("paused"),
});

export const routeStopSchema = z.discriminatedUnion("kind", [
  answerStopSchema,
  limitStopSchema,
  failedStopSchema,
  needsStopSchema,
  pausedStopSchema,
]);
