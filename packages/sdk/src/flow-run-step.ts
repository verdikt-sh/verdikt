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

export const flowRunStepSchema = z.discriminatedUnion("kind", [
  flowRunSkillStepSchema,
  flowRunScriptStepSchema,
  flowRunAskStepSchema,
]);

export const askFieldSchema = z.strictObject({
  name: z.string(),
  type: z.enum(["text", "choice"]),
  label: z.string().nullable(),
  required: z.boolean(),
  options: z.array(z.string()),
});

export const askSuspensionSchema = z.strictObject({
  kind: z.literal("ask"),
  question: z.string(),
  fields: z.array(askFieldSchema),
  buttons: z.array(z.string()),
  continues: z.boolean(),
});

export const approvalSuspensionSchema = z.strictObject({
  kind: z.literal("approval"),
  payload: z.string(),
});

export const suspensionSchema = z.discriminatedUnion("kind", [
  askSuspensionSchema,
  approvalSuspensionSchema,
]);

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
