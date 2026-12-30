import { z } from "zod";

export const toolCallStatusSchema = z.enum([
  "waiting",
  "running",
  "passed",
  "failed",
  "refused",
]);

export const toolCallEndingSchema = z.enum([
  "code",
  "signal",
  "timeout",
  "stopped",
  "interrupted",
  "not-started",
  "refused",
]);

export const toolAgentCallerSchema = z.strictObject({
  kind: z.literal("agent"),
  taskId: z.string(),
  sessionId: z.string(),
  agent: z.string(),
});

export const toolFlowCallerSchema = z.strictObject({
  kind: z.literal("flow"),
  taskId: z.string(),
  runId: z.string(),
  stepSeq: z.number().int().nonnegative(),
  attempt: z.number().int().nonnegative(),
  flow: z.string(),
});

export const toolCallerSchema = z.discriminatedUnion("kind", [
  z.strictObject({ kind: z.literal("person") }),
  toolAgentCallerSchema,
  toolFlowCallerSchema,
]);

export const toolGivenSchema = z.strictObject({
  values: z.record(z.string(), z.array(z.string())),
  arguments: z.array(z.string()),
});

export const toolKeptGivenSchema = toolGivenSchema.extend({
  masked: z.strictObject({
    values: z.array(z.string()),
    arguments: z.boolean(),
  }),
});

export const toolAskerSchema = z.discriminatedUnion("kind", [
  toolAgentCallerSchema,
  toolFlowCallerSchema,
]);

export type ToolCallStatus = z.infer<typeof toolCallStatusSchema>;
export type ToolCallEnding = z.infer<typeof toolCallEndingSchema>;
export type ToolCaller = z.infer<typeof toolCallerSchema>;
export type ToolGiven = z.infer<typeof toolGivenSchema>;
export type ToolKeptGiven = z.infer<typeof toolKeptGivenSchema>;
export type ToolAsker = z.infer<typeof toolAskerSchema>;
