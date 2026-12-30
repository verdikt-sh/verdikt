import { eventIterator, oc } from "@orpc/contract";
import { z } from "zod";

import {
  flowOpenedSchema,
  newToolNameSchema,
  toolNameSchema,
} from "./flow-local.js";
import { secretSetSchema, startSecretSchema } from "./flow-secret.contract";
import {
  outputTypeSchema,
  scriptDiffSchema,
  scriptLogLineSchema,
} from "./script.contract.js";
import {
  toolAskerSchema,
  toolCallEndingSchema,
  toolCallerSchema,
  toolCallStatusSchema,
  toolGivenSchema,
  toolKeptGivenSchema,
} from "./tool-call.js";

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
  name: toolNameSchema,
});

export const toolDiffSchema = scriptDiffSchema.extend({
  files: z.array(z.string()),
});

export const readToolInputSchema = getToolInputSchema.extend({
  conversationId: z.uuid().optional(),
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

export const startToolSchema = z.strictObject({
  name: z.string(),
  script: z.string(),
  language: toolLanguageSchema.nullable(),
  description: z.string().nullable(),
  secrets: z.array(z.string()),
  confirm: toolConfirmSchema,
  helpers: z.array(z.string()),
  loadsOutside: z.boolean(),
  reason: z.enum(["new", "changed"]),
  fingerprint: z.string(),
  content: z.string(),
  diff: toolDiffSchema.nullable(),
  changedBy: z.string().nullable(),
  changedAt: z.string().nullable(),
});

export const startToolsSchema = z.strictObject({
  branch: z.string().nullable(),
  questions: z.array(startToolSchema),
  canLeaveOut: z.boolean(),
  secrets: z.array(startSecretSchema),
});

export const shownToolSchema = z.object({
  name: toolNameSchema,
  fingerprint: z.string().min(1),
});

export const shownToolsSchema = z.array(shownToolSchema).default([]);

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

export const toolUseSchema = z.strictObject({
  repoId: z.uuid().nullable(),
  name: z.string(),
  usedBy: z.array(z.string()),
  allowedIn: z.array(z.string()),
});

export const toolUsesSchema = z.strictObject({
  uses: z.array(toolUseSchema),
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
  isText: z.boolean(),
  isCut: z.boolean(),
});

export const toolCallDetailSchema = toolCallSchema.extend({
  runsIn: z.string().nullable(),
  failure: z.string().nullable(),
  outputs: z.array(toolCallOutputSchema).nullable(),
});

export const runToolInputSchema = readToolInputSchema.extend({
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
  orgId: z.uuid().nullable(),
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
  orgId: z.uuid().nullable(),
});

export const lastToolCallsInputSchema = z.object({
  orgId: z.uuid().nullable(),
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

export const toolCallsInEverySpaceInputSchema = toolCallsInputSchema.omit({
  orgId: true,
});

export const toolCallInSpaceSchema = toolCallSchema.extend({
  orgId: z.uuid().nullable(),
});

export const toolCallsInEverySpaceSchema = z.strictObject({
  calls: z.array(toolCallInSpaceSchema),
});

export const lastToolCallInSpaceSchema = lastToolCallSchema.extend({
  orgId: z.uuid().nullable(),
});

export const lastToolCallsInEverySpaceSchema = z.strictObject({
  calls: z.array(lastToolCallInSpaceSchema),
});

export const toolCallSpaceSchema = z.strictObject({
  orgId: z.uuid().nullable(),
});

export const toolCallsChangeSchema = z.strictObject({});

export const taskToolCallsInputSchema = z.strictObject({ taskId: z.uuid() });

export const toolTrustAskSchema = z.strictObject({
  kind: z.literal("trust"),
  trust: z.enum(["new", "changed"]),
  language: toolLanguageSchema.nullable(),
  content: z.string(),
  diff: toolDiffSchema.nullable(),
  helpers: z.array(z.string()),
  loadsOutside: z.boolean(),
  secrets: z.array(z.string()),
  confirm: toolConfirmSchema,
  before: z
    .strictObject({
      secrets: z.array(z.string()),
      confirm: toolConfirmSchema,
    })
    .nullable(),
  changedInTask: z.boolean(),
  changedBy: z.string().nullable(),
  inRepoAtStart: z.boolean().nullable(),
  newInCheckout: z.boolean(),
  mayKeep: z.boolean(),
});

export const toolConfirmAskSchema = z.strictObject({
  kind: z.literal("confirm"),
  confirm: z.enum(["once", "always"]),
  by: z.enum(["step", "tool"]),
  given: toolGivenSchema,
  defaults: z.array(z.string()),
});

export const toolSecretAskSchema = z.strictObject({
  kind: z.literal("secret"),
  secret: z.string(),
  lookedIn: z.array(z.enum(["settings", "env-file"])),
  envFileUnreadable: z.boolean(),
});

export const toolQuestionSchema = z.strictObject({
  id: z.uuid(),
  callId: z.uuid(),
  taskId: z.string(),
  askedAt: z.string(),
  caller: toolAskerSchema,
  by: z.string(),
  repoId: z.uuid().nullable(),
  name: z.string(),
  level: toolLevelSchema,
  file: z.string(),
  description: z.string().nullable(),
  fingerprint: z.string(),
  ask: z.discriminatedUnion("kind", [
    toolTrustAskSchema,
    toolConfirmAskSchema,
    toolSecretAskSchema,
  ]),
});

export const toolQuestionsSchema = z.strictObject({
  questions: z.array(toolQuestionSchema),
});

export const answerToolQuestionInputSchema = z.strictObject({
  questionId: z.uuid(),
  answer: z.enum(["yes", "no"]),
  keepWhileEditing: z.boolean(),
  secret: z.string().max(65_536).nullable(),
});

export const toolQuestionAnsweredSchema = z.strictObject({
  outcome: z.enum(["done", "denied", "changed", "not-saved", "gone"]),
  notSaved: secretSetSchema.nullable(),
});

export const createToolFileInputSchema = z.object({
  repoId: z.uuid().nullable(),
  name: newToolNameSchema,
});

export const toolGuideSchema = z.strictObject({ text: z.string() });

export const toolContract = {
  groups: oc.output(toolGroupsSchema),
  watchCatalog: oc.output(eventIterator(toolCatalogChangeSchema)),
  get: oc.input(readToolInputSchema).output(toolDetailReadSchema),
  uses: oc.output(toolUsesSchema),
  files: oc.input(listToolFilesInputSchema).output(toolFilesSchema),
  guide: oc.output(toolGuideSchema),
  createFile: oc.input(createToolFileInputSchema).output(toolFileShownSchema),
  showFile: oc.input(showToolFileInputSchema).output(toolFileShownSchema),
  remove: oc.input(toolFileInputSchema).output(toolDoneSchema),
  run: oc.input(runToolInputSchema).output(toolRunAnswerSchema),
  watchCall: oc
    .input(watchToolCallInputSchema)
    .output(eventIterator(toolCallChangeSchema)),
  stop: oc.input(toolCallInputSchema).output(toolDoneSchema),
  calls: oc.input(toolCallsInputSchema).output(toolCallsSchema),
  lastCalls: oc.input(lastToolCallsInputSchema).output(lastToolCallsSchema),
  callsInEverySpace: oc
    .input(toolCallsInEverySpaceInputSchema)
    .output(toolCallsInEverySpaceSchema),
  lastCallsInEverySpace: oc.output(lastToolCallsInEverySpaceSchema),
  spaceOfCall: oc.input(toolCallInputSchema).output(toolCallSpaceSchema),
  watchCalls: oc.output(eventIterator(toolCallsChangeSchema)),
  taskCalls: oc.input(taskToolCallsInputSchema).output(toolCallsSchema),
  watchTaskCalls: oc
    .input(taskToolCallsInputSchema)
    .output(eventIterator(toolCallsChangeSchema)),
  watchQuestions: oc.output(eventIterator(toolQuestionsSchema)),
  answer: oc
    .input(answerToolQuestionInputSchema)
    .output(toolQuestionAnsweredSchema),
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
export type GetToolInput = z.infer<typeof readToolInputSchema>;
export type ToolDiff = z.infer<typeof toolDiffSchema>;
export type ToolDetail = z.infer<typeof toolDetailSchema>;
export type ToolDetailRead = z.infer<typeof toolDetailReadSchema>;
export type ToolFileInput = z.infer<typeof toolFileInputSchema>;
export type ShowToolFileInput = z.infer<typeof showToolFileInputSchema>;
export type ToolFileShown = z.infer<typeof toolFileShownSchema>;
export type ToolUse = z.infer<typeof toolUseSchema>;
export type ToolUses = z.infer<typeof toolUsesSchema>;
export type CreateToolFileInput = z.infer<typeof createToolFileInputSchema>;
export type ToolGuide = z.infer<typeof toolGuideSchema>;
export type ToolDone = z.infer<typeof toolDoneSchema>;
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
export type LastToolCallsInput = z.infer<typeof lastToolCallsInputSchema>;
export type ToolCalls = z.infer<typeof toolCallsSchema>;
export type LastToolCall = z.infer<typeof lastToolCallSchema>;
export type LastToolCalls = z.infer<typeof lastToolCallsSchema>;
export type ToolCallsInEverySpaceInput = z.infer<
  typeof toolCallsInEverySpaceInputSchema
>;
export type ToolCallInSpace = z.infer<typeof toolCallInSpaceSchema>;
export type ToolCallsInEverySpace = z.infer<typeof toolCallsInEverySpaceSchema>;
export type LastToolCallInSpace = z.infer<typeof lastToolCallInSpaceSchema>;
export type LastToolCallsInEverySpace = z.infer<
  typeof lastToolCallsInEverySpaceSchema
>;
export type ToolCallSpace = z.infer<typeof toolCallSpaceSchema>;
export type ToolCallsChange = z.infer<typeof toolCallsChangeSchema>;
export type StartTool = z.infer<typeof startToolSchema>;
export type StartTools = z.infer<typeof startToolsSchema>;
export type TaskToolCallsInput = z.infer<typeof taskToolCallsInputSchema>;
export type ToolTrustAsk = z.infer<typeof toolTrustAskSchema>;
export type ToolConfirmAsk = z.infer<typeof toolConfirmAskSchema>;
export type ToolSecretAsk = z.infer<typeof toolSecretAskSchema>;
export type ToolQuestion = z.infer<typeof toolQuestionSchema>;
export type ToolQuestions = z.infer<typeof toolQuestionsSchema>;
export type AnswerToolQuestionInput = z.infer<
  typeof answerToolQuestionInputSchema
>;
export type ToolQuestionAnswered = z.infer<typeof toolQuestionAnsweredSchema>;
