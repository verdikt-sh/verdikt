import { eventIterator, oc } from "@orpc/contract";
import { z } from "zod";

import { flowOpenedSchema } from "./flow-local.js";
import { startSecretSchema } from "./flow-secret.contract";
import {
  outputTypeSchema,
  scriptDiffSchema,
  scriptLogLineSchema,
} from "./script.contract.js";

export const toolLevelSchema = z.enum(["project", "personal"]);

export const toolLanguageSchema = z.enum(["py", "ts", "sh", "js", "rb"]);

export const toolInputTypeSchema = z.enum([
  "text",
  "number",
  "choice",
  "file",
  "switch",
]);

export const toolConfirmSchema = z.enum(["none", "once", "always"]);

export const toolTrustSchema = z.enum(["trusted", "new", "changed"]);

export const toolInputSchema = z.strictObject({
  name: z.string(),
  type: toolInputTypeSchema,
  required: z.boolean(),
  default: z.string().nullable(),
  options: z.array(z.string()),
  min: z.number().nullable(),
  max: z.number().nullable(),
  many: z.boolean(),
  description: z.string().nullable(),
});

export const toolOutputSchema = z.strictObject({
  name: z.string(),
  type: outputTypeSchema,
  required: z.boolean(),
});

export const toolProblemSchema = z.strictObject({
  reason: z.string(),
  line: z.number().int().positive().nullable(),
  files: z.array(z.string()).min(1),
});

export const toolSummarySchema = z.strictObject({
  name: z.string(),
  level: toolLevelSchema,
  repoName: z.string().nullable(),
  file: z.string(),
  script: z.string(),
  language: toolLanguageSchema.nullable(),
  runsWith: z.string(),
  description: z.string().nullable(),
  inputs: z.array(toolInputSchema),
  outputs: z.array(toolOutputSchema),
  secrets: z.array(z.string()),
  confirm: toolConfirmSchema,
  timeoutMs: z.number().int().positive(),
  trust: toolTrustSchema,
  helpers: z.array(z.string()),
  problem: toolProblemSchema.nullable(),
  hidesPersonal: z.boolean(),
  hiddenIn: z.array(z.string()),
});

export const toolGroupSchema = z.strictObject({
  repoId: z.uuid(),
  repoName: z.string(),
  tools: z.array(toolSummarySchema),
});

export const toolGroupsSchema = z.strictObject({
  groups: z.array(toolGroupSchema),
  personal: z.array(toolSummarySchema),
});

export const toolCatalogChangeSchema = z.strictObject({});

export const getToolInputSchema = z.strictObject({
  repoId: z.uuid().nullable(),
  name: z.string().min(1).max(1024),
});

export const toolDiffSchema = scriptDiffSchema.extend({
  files: z.array(z.string()),
});

export const toolDetailSchema = toolSummarySchema.extend({
  source: z.string(),
  approval: z.strictObject({
    fingerprint: z.string(),
    content: z.string(),
    diff: toolDiffSchema.nullable(),
    holdsMore: z.boolean(),
    loadsOutside: z.boolean(),
  }),
  changedBy: z.string().nullable(),
  changedAt: z.string().nullable(),
  runsIn: z.string(),
  foundSecrets: z.array(startSecretSchema),
  envFileUnreadable: z.boolean(),
});

export const toolDetailReadSchema = toolDetailSchema.nullable();

export const listToolFilesInputSchema = z.strictObject({ repoId: z.uuid() });

export const toolFilesSchema = z.strictObject({
  files: z.array(z.string()),
  truncated: z.boolean(),
});

export const toolFileInputSchema = getToolInputSchema.extend({
  file: z.string().min(1).max(4096),
});

export const showToolFileInputSchema = toolFileInputSchema.extend({
  with: z.enum(["editor", "file-manager"]),
});

export const toolFileShownSchema = flowOpenedSchema;

export const toolDoneSchema = z.null();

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

export const toolCallerSchema = z.discriminatedUnion("kind", [
  z.strictObject({ kind: z.literal("person") }),
  z.strictObject({
    kind: z.literal("agent"),
    taskId: z.string(),
    sessionId: z.string(),
  }),
  z.strictObject({
    kind: z.literal("flow"),
    taskId: z.string(),
    runId: z.string(),
    stepSeq: z.number().int().nonnegative(),
  }),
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

export const toolCallSchema = z.strictObject({
  id: z.uuid(),
  name: z.string(),
  level: toolLevelSchema,
  caller: toolCallerSchema,
  given: toolKeptGivenSchema,
  status: toolCallStatusSchema,
  ending: toolCallEndingSchema.nullable(),
  exitCode: z.number().int().nullable(),
  createdAt: z.string(),
  startedAt: z.string().nullable(),
  endedAt: z.string().nullable(),
});

export const toolCallOutputSchema = z.strictObject({
  name: z.string(),
  value: z.string().nullable(),
  isCut: z.boolean(),
});

export const toolCallDetailSchema = toolCallSchema.extend({
  failure: z.string().nullable(),
  outputs: z.array(toolCallOutputSchema).nullable(),
});

export const runToolInputSchema = getToolInputSchema.extend({
  shown: z.strictObject({
    level: toolLevelSchema,
    fingerprint: z.string(),
  }),
  trusts: z.boolean(),
  given: toolGivenSchema,
});

export const toolRunStartedSchema = z.strictObject({
  kind: z.literal("started"),
  callId: z.uuid(),
});

export const toolRunChangedSchema = z.strictObject({
  kind: z.literal("changed"),
});

export const toolRunAnswerSchema = z.strictObject({
  answer: z.discriminatedUnion("kind", [
    toolRunStartedSchema,
    toolRunChangedSchema,
  ]),
});

export const toolCallInputSchema = z.strictObject({ callId: z.uuid() });

export const watchToolCallInputSchema = toolCallInputSchema.extend({
  after: z.number().int().min(0),
});

export const toolCallChangeSchema = z.strictObject({
  call: toolCallDetailSchema.nullable(),
  lines: z.array(scriptLogLineSchema),
  dropped: z.number().int(),
  next: z.number().int(),
});

export const toolCallsInputSchema = getToolInputSchema.extend({
  level: toolLevelSchema,
  limit: z.number().int().min(1).max(100),
});

export const toolCallsSchema = z.strictObject({
  calls: z.array(toolCallSchema),
});

export const lastToolCallSchema = z.strictObject({
  repoId: z.uuid().nullable(),
  call: toolCallSchema,
});

export const lastToolCallsSchema = z.strictObject({
  calls: z.array(lastToolCallSchema),
});

export const toolCallsChangeSchema = z.strictObject({});

export const toolContract = {
  groups: oc.output(toolGroupsSchema),
  watchCatalog: oc.output(eventIterator(toolCatalogChangeSchema)),
  get: oc.input(getToolInputSchema).output(toolDetailReadSchema),
  files: oc.input(listToolFilesInputSchema).output(toolFilesSchema),
  showFile: oc.input(showToolFileInputSchema).output(toolFileShownSchema),
  remove: oc.input(toolFileInputSchema).output(toolDoneSchema),
  run: oc.input(runToolInputSchema).output(toolRunAnswerSchema),
  watchCall: oc
    .input(watchToolCallInputSchema)
    .output(eventIterator(toolCallChangeSchema)),
  stop: oc.input(toolCallInputSchema).output(toolDoneSchema),
  calls: oc.input(toolCallsInputSchema).output(toolCallsSchema),
  lastCalls: oc.output(lastToolCallsSchema),
  watchCalls: oc.output(eventIterator(toolCallsChangeSchema)),
};

export type ToolLevel = z.infer<typeof toolLevelSchema>;
export type ToolLanguage = z.infer<typeof toolLanguageSchema>;
export type ToolInputType = z.infer<typeof toolInputTypeSchema>;
export type ToolConfirm = z.infer<typeof toolConfirmSchema>;
export type ToolTrust = z.infer<typeof toolTrustSchema>;
export type ToolInput = z.infer<typeof toolInputSchema>;
export type ToolOutput = z.infer<typeof toolOutputSchema>;
export type ToolProblem = z.infer<typeof toolProblemSchema>;
export type ToolSummary = z.infer<typeof toolSummarySchema>;
export type ToolGroup = z.infer<typeof toolGroupSchema>;
export type ToolGroups = z.infer<typeof toolGroupsSchema>;
export type ToolCatalogChange = z.infer<typeof toolCatalogChangeSchema>;
export type GetToolInput = z.infer<typeof getToolInputSchema>;
export type ToolDiff = z.infer<typeof toolDiffSchema>;
export type ToolDetail = z.infer<typeof toolDetailSchema>;
export type ToolDetailRead = z.infer<typeof toolDetailReadSchema>;
export type ToolFileInput = z.infer<typeof toolFileInputSchema>;
export type ShowToolFileInput = z.infer<typeof showToolFileInputSchema>;
export type ToolFileShown = z.infer<typeof toolFileShownSchema>;
export type ToolDone = z.infer<typeof toolDoneSchema>;
export type ToolCallStatus = z.infer<typeof toolCallStatusSchema>;
export type ToolCallEnding = z.infer<typeof toolCallEndingSchema>;
export type ToolCaller = z.infer<typeof toolCallerSchema>;
export type ToolGiven = z.infer<typeof toolGivenSchema>;
export type ToolKeptGiven = z.infer<typeof toolKeptGivenSchema>;
export type ToolCall = z.infer<typeof toolCallSchema>;
export type ToolCallOutput = z.infer<typeof toolCallOutputSchema>;
export type ToolCallDetail = z.infer<typeof toolCallDetailSchema>;
export type ListToolFilesInput = z.infer<typeof listToolFilesInputSchema>;
export type ToolFiles = z.infer<typeof toolFilesSchema>;
export type RunToolInput = z.infer<typeof runToolInputSchema>;
export type ToolRunStarted = z.infer<typeof toolRunStartedSchema>;
export type ToolRunChanged = z.infer<typeof toolRunChangedSchema>;
export type ToolRunAnswer = z.infer<typeof toolRunAnswerSchema>;
export type ToolCallInput = z.infer<typeof toolCallInputSchema>;
export type WatchToolCallInput = z.infer<typeof watchToolCallInputSchema>;
export type ToolCallChange = z.infer<typeof toolCallChangeSchema>;
export type ToolCallsInput = z.infer<typeof toolCallsInputSchema>;
export type ToolCalls = z.infer<typeof toolCallsSchema>;
export type LastToolCall = z.infer<typeof lastToolCallSchema>;
export type LastToolCalls = z.infer<typeof lastToolCallsSchema>;
export type ToolCallsChange = z.infer<typeof toolCallsChangeSchema>;
