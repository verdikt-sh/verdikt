import { z } from "zod";

import { budgetSchema } from "./flow-run-step.js";
import {
  agentIdSchema,
  effortSchema,
  modelSchema,
  permissionModeSchema,
} from "./preference.contract.js";
import { startRefSchema } from "./repo.contract.js";
import { outputTypeSchema, scriptDiffSchema } from "./script.contract.js";
import { PROMPT_MAX_LENGTH } from "./task-title.js";

export const inputTypeSchema = z.enum([
  "prompt",
  "text",
  "number",
  "choice",
  "path",
  "member",
  "model",
  "date",
  "url",
  "list",
  "switch",
  "file",
  "branch",
  "skill",
]);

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
  z.strictObject({ kind: z.literal("worktree") }),
]);

export const flowLevelSchema = z.enum(["organisation", "project", "personal"]);

export const offeredFlowLevelSchema = flowLevelSchema.exclude(["organisation"]);

const flowVersionSchema = z.enum(["base", "local"]);

export const launchFromSchema = flowVersionSchema.default("base");

const runAgainFromSchema = z.enum([...flowVersionSchema.options, "worktree"]);

export const localCopySchema = z.strictObject({
  files: z.number().int().positive(),
  only: z.boolean(),
  outdated: z.boolean(),
  branch: z.string().nullable(),
});

const listedLocalFileSchema = z.strictObject({
  path: z.string(),
  change: z.enum(["changed", "new", "deleted"]),
  digest: z.string().nullable(),
});

export const discardFlowFilesInputSchema = z.strictObject({
  id: z.string().min(1),
  files: z.array(listedLocalFileSchema),
});

export const localFileSchema = listedLocalFileSchema.extend({
  discarded: z.boolean(),
  diff: scriptDiffSchema.nullable(),
});

export const localChangesSchema = z.strictObject({
  files: z.array(localFileSchema),
  stepCount: z.number().int().nonnegative(),
  problem: z.string().nullable(),
  problemDetail: flowProblemDetailSchema.nullable(),
});

export const flowDeletionReadSchema = z
  .strictObject({ files: z.array(listedLocalFileSchema) })
  .nullable();

export const localDiscardedSchema = z.strictObject({
  restored: z.number().int().nonnegative(),
  deleted: z.number().int().nonnegative(),
  kept: z.number().int().nonnegative(),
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

export const newToolNameSchema = z.string().trim().min(1).max(64);

export const createFlowFileInputSchema = z.object({
  repoId: z.uuid().nullable(),
  level: newFlowLevelSchema,
  name: flowNameSchema,
});

export const toolNameSchema = z.string().min(1).max(1024);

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

export const withoutToolsSchema = z.array(toolNameSchema).default([]);

export const askToolsOfSchema = z.array(z.string().min(1)).default([]);

export const startQuestionSchema = z.strictObject({
  role: z.enum(["launch", "flow"]),
  level: flowLevelSchema,
  root: z.string(),
  script: z.string(),
  reason: z.enum(["new", "changed"]),
  fingerprint: z.string(),
  content: z.string(),
  diff: scriptDiffSchema.nullable(),
});

export const startFlowTrustSchema = z.strictObject({
  flow: z.string(),
  level: flowLevelSchema,
  path: z.string(),
  reason: z.enum(["branch", "local", "personal", "tools"]),
  branch: z.string().nullable(),
  base: z.string().nullable(),
  content: z.string(),
  diff: scriptDiffSchema.nullable(),
  changedBy: z.string().nullable(),
  changedAt: z.string().nullable(),
  tools: z.array(z.string()),
  fingerprint: z.string(),
});

export const shownFlowTrustsSchema = z
  .array(z.object({ flow: z.string().min(1), fingerprint: z.string().min(1) }))
  .default([]);

export const filledInputsSchema = z
  .record(z.string().min(1), z.string().max(PROMPT_MAX_LENGTH))
  .nullable()
  .default(null);

export const prepareFlowInputSchema = z.object({
  repoId: z.uuid().nullable(),
  prompt: z.string().trim().min(1).max(PROMPT_MAX_LENGTH),
  inputs: filledInputsSchema,
  from: launchFromSchema,
  agent: agentIdSchema.optional(),
  stepsAgent: agentIdSchema.nullish(),
  model: modelSchema,
  effort: effortSchema,
  permissionMode: permissionModeSchema,
  fastMode: z.boolean(),
  startRef: startRefSchema,
  taskId: z.uuid().nullable().default(null),
});

const runAgainTargetSchema = z.object({
  runId: z.string().min(1),
  from: runAgainFromSchema.default("base"),
});

export const runAgainPreviewSchema = z.object({
  runId: z.string().min(1),
  from: runAgainFromSchema.nullable().default(null),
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
  "input",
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

export const runAgainCodeSchema = z.strictObject({
  current: z.string().nullable(),
  branch: z.string(),
  start: z.enum(["stays", "before", "left", "now"]),
  checkpoints: z.array(z.string()),
  blocked: z.string().nullable(),
});

const otherLabelSchema = z.strictObject({
  key: z.string(),
  own: z.string().nullable(),
  task: z.string().nullable(),
  needsOwnTask: z.boolean(),
});

const againInNewTaskSchema = z.strictObject({
  repoId: z.string(),
  prompt: z.string(),
  inputs: z.record(z.string(), z.string()).nullable(),
  from: flowVersionSchema,
  choices: z.strictObject({
    model: modelSchema,
    effort: effortSchema,
    permissionMode: permissionModeSchema,
    fastMode: z.boolean(),
  }),
  stepsAgent: agentIdSchema.nullable(),
  agents: z.array(z.string()),
  onCheckout: z.boolean(),
  secrets: z.array(z.string()),
});

export const runAgainViewSchema = z.strictObject({
  runId: z.string(),
  taskId: z.string(),
  flowId: z.string(),
  flowName: z.string(),
  number: z.number().int().positive(),
  from: runAgainFromSchema,
  level: flowLevelSchema,
  source: flowSourceSchema.nullable(),
  commitBefore: z.string().nullable(),
  commitAfter: z.string().nullable(),
  refused: z.string().nullable(),
  rows: z.array(againRowSchema),
  flowGone: z.boolean(),
  unchanged: z.boolean(),
  changed: z.boolean(),
  inWorktree: z.boolean(),
  code: runAgainCodeSchema.nullable(),
  ab: abAgainViewSchema.nullable(),
  otherLabels: z.array(otherLabelSchema),
  newTask: againInNewTaskSchema,
});

export const findLaunchScriptInputSchema = z.object({
  repoId: z.uuid(),
  startRef: startRefSchema,
});

export const launchScriptFoundSchema = z.strictObject({ found: z.boolean() });

export type FindLaunchScriptInput = z.infer<typeof findLaunchScriptInputSchema>;
export type LaunchScriptFound = z.infer<typeof launchScriptFoundSchema>;
export type CreateFlowFileInput = z.infer<typeof createFlowFileInputSchema>;
export type FilledInputs = z.infer<typeof filledInputsSchema>;
export type FlowFileCreated = z.infer<typeof flowFileCreatedSchema>;
export type FlowOpened = z.infer<typeof flowOpenedSchema>;
export type FlowProblemDetail = z.infer<typeof flowProblemDetailSchema>;
export type FlowSource = z.infer<typeof flowSourceSchema>;
export type DiscardFlowFilesInput = z.infer<typeof discardFlowFilesInputSchema>;
export type ListedLocalFile = z.infer<typeof listedLocalFileSchema>;
export type RunAgainFrom = z.infer<typeof runAgainFromSchema>;
export type LaunchFrom = z.infer<typeof launchFromSchema>;
export type StartFlowTrust = z.infer<typeof startFlowTrustSchema>;
export type LocalChanges = z.infer<typeof localChangesSchema>;
export type LocalCopy = z.infer<typeof localCopySchema>;
export type FlowDeletionRead = z.infer<typeof flowDeletionReadSchema>;
export type LocalDiscarded = z.infer<typeof localDiscardedSchema>;
export type LocalFile = z.infer<typeof localFileSchema>;
export type NewFlowLevel = z.infer<typeof newFlowLevelSchema>;
export type StartQuestion = z.infer<typeof startQuestionSchema>;
export type PrepareFlowInput = z.infer<typeof prepareFlowInputSchema>;
export type AbAgain = z.infer<typeof abAgainSchema>;
export type AbAgainView = z.infer<typeof abAgainViewSchema>;
export type CheckedVariant = z.infer<typeof checkedVariantSchema>;
export type RunAgainInput = z.infer<typeof runAgainInputSchema>;
export type RunAgainPreview = z.infer<typeof runAgainPreviewSchema>;
export type RunAgainCode = z.infer<typeof runAgainCodeSchema>;
export type RunAgainView = z.infer<typeof runAgainViewSchema>;
export type ProblemPlace = z.infer<typeof problemPlaceSchema>;
export type SourceLine = z.infer<typeof sourceLineSchema>;

export const notReadyInSchema = z.strictObject({
  repo: z.string(),
  repoPath: z.string(),
  problem: z.string(),
});

export type NotReadyIn = z.infer<typeof notReadyInSchema>;

export const flowIdInputSchema = z.object({ id: z.string().min(1) });

export type FlowIdInput = z.infer<typeof flowIdInputSchema>;

export const flowCatalogChangeSchema = z.strictObject({});

export type FlowCatalogChange = z.infer<typeof flowCatalogChangeSchema>;

export const flowTrustedSchema = z.strictObject({
  trusted: z.number().int().nonnegative(),
});

export type FlowTrusted = z.infer<typeof flowTrustedSchema>;
export type InputType = z.infer<typeof inputTypeSchema>;
export type ToolLevel = z.infer<typeof toolLevelSchema>;
export type ToolLanguage = z.infer<typeof toolLanguageSchema>;
export type ToolInputType = z.infer<typeof toolInputTypeSchema>;
export type ToolConfirm = z.infer<typeof toolConfirmSchema>;
export type ToolTrust = z.infer<typeof toolTrustSchema>;
export type ToolInput = z.infer<typeof toolInputSchema>;
export type ToolOutput = z.infer<typeof toolOutputSchema>;
