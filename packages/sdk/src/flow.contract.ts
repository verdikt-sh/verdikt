import { eventIterator, oc } from "@orpc/contract";
import { z } from "zod";

import {
  createFlowFileInputSchema,
  type filledInputsSchema,
  flowFileCreatedSchema,
  flowOpenedSchema,
  flowProblemDetailSchema,
  flowSourceSchema,
  type launchFromSchema,
  localChangesSchema,
  listedItemSchema,
  localCopySchema,
  localDiscardedSchema,
  type localFileSchema,
  type newFlowLevelSchema,
  newFlowReadSchema,
  type newFlowSchema,
  prepareFlowInputSchema,
  type abAgainSchema,
  type abAgainViewSchema,
  type checkedVariantSchema,
  runAgainInputSchema,
  runAgainTargetSchema,
  runAgainViewSchema,
  type problemPlaceSchema,
  type sourceLineSchema,
} from "./flow-local.js";
import {
  type answerStopSchema,
  type approvalSuspensionSchema,
  type askFieldSchema,
  type askSuspensionSchema,
  type choiceSuspensionSchema,
  type failedStopSchema,
  type flowRunAskStepSchema,
  type flowRunChooseStepSchema,
  type flowRunScriptStepSchema,
  type flowRunSkillStepSchema,
  flowRunStepSchema,
  type limitStopSchema,
  type needsStopSchema,
  type pausedStopSchema,
  budgetSchema,
  routeStopSchema,
  runItemSchema,
  runStatusSchema,
  runVariantSchema,
  recordedAnswerSchema,
  stepStatusSchema,
  suspensionSchema,
} from "./flow-run-step.js";
import { startSecretSchema } from "./flow-secret.contract.js";
import {
  type changedEdgeSchema,
  type changedStepSchema,
  type flowComparisonSchema,
  flowChangesReadSchema,
  type flowChangesSchema,
  type flowStepEdgeSchema,
  type lastFlowChangeSchema,
  flowStepSchema,
} from "./flow-step.js";
import { startSignInSchema } from "./mcp-server.contract.js";
import { effortSchema } from "./preference.contract.js";
import {
  flowSuggestedSchema,
  scriptDiffSchema,
  stepOutputSchema,
  suggestInputSchema,
  suggestTrustedSchema,
  taskOutputSchema,
  trustSuggestInputSchema,
} from "./script.contract.js";

export const flowLevelSchema = z.enum(["organisation", "project", "personal"]);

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
  local: localCopySchema.nullable(),
});

export const flowListSchema = z.strictObject({
  flows: z.array(flowSummarySchema),
});

export const flowRunInputSchema = z.object({ sessionId: z.uuid() });

export const nextStepInputSchema = z.object({
  sessionId: z.uuid(),
  fromStep: z.number().int().min(0),
});

export const sessionTargetSchema = z.strictObject({
  kind: z.literal("session"),
  sessionId: z.string(),
});

export const stepRunTargetSchema = z.strictObject({
  kind: z.literal("step"),
  runId: z.string(),
  seq: z.number().int().nonnegative(),
});

export const stepTargetSchema = z.discriminatedUnion("kind", [
  sessionTargetSchema,
  stepRunTargetSchema,
]);

export const runStepInputSchema = z.object({
  runId: z.string().min(1),
  seq: z.number().int().min(0),
});

export const runInputSchema = z.object({
  runId: z.string().min(1),
});

export const restartRunInputSchema = runInputSchema.extend({
  index: z.number().int().min(0),
  args: z.string().nullable(),
});

export const enterOutputInputSchema = runStepInputSchema.extend({
  key: z.string().min(1),
  value: z.string().min(1),
});

export const answerStepInputSchema = runStepInputSchema.extend({
  answer: z.string().min(1),
  fields: z.record(z.string(), z.string()),
});

export const flowRunSchema = z.strictObject({
  runId: z.string(),
  status: runStatusSchema,
  flowName: z.string(),
  source: flowSourceSchema.nullable(),
  steps: z.array(flowRunStepSchema),
  seq: z.number().int().nonnegative(),
  stepIndex: z.number().int().nonnegative(),
  round: z.number().int().nonnegative(),
  missing: z.array(z.string()),
  stop: routeStopSchema.nullable(),
  paused: z.boolean(),
  suspension: suspensionSchema.nullable(),
  answer: recordedAnswerSchema.nullable(),
  done: z.boolean(),
  upcoming: z.number().int().nonnegative().nullable(),
  next: stepTargetSchema.nullable(),
});

export const flowRunReadSchema = flowRunSchema.nullable();

export const taskRunsInputSchema = z.object({
  taskIds: z.array(z.uuid()).max(1000),
});

export const taskRunStepSchema = z.strictObject({
  seq: z.number().int().nonnegative(),
  stepId: z.string(),
  round: z.number().int().nonnegative(),
  looped: z.boolean(),
  status: runStatusSchema,
  target: stepTargetSchema,
  item: runItemSchema.nullable(),
  kept: z.boolean(),
  variants: z.array(runVariantSchema).nullable(),
  keepFailure: z.string().nullable(),
});

export const taskRunSchema = z.strictObject({
  taskId: z.string(),
  runId: z.string(),
  flowName: z.string(),
  number: z.number().int().positive(),
  keptFrom: z.number().int().positive().nullable(),
  numbered: z.boolean(),
  status: runStatusSchema,
  stepIndex: z.number().int().nonnegative(),
  stepCount: z.number().int().nonnegative(),
  steps: z.array(taskRunStepSchema),
  outputs: z.array(taskOutputSchema),
});

export const taskRunsSchema = z.strictObject({
  runs: z.array(taskRunSchema),
});

export const stepsOfRunInputSchema = z.object({ runId: z.string().min(1) });

export const stepRunSchema = taskRunStepSchema.extend({
  outputs: z.array(stepOutputSchema),
  answer: z.string().nullable(),
  startedAt: z.string(),
  endedAt: z.string().nullable(),
});

export const stepEdgeSchema = z.strictObject({
  answer: z.string().nullable(),
  to: z.string().nullable(),
  taken: z.boolean(),
});

export const stepWithRunsSchema = z.strictObject({
  id: z.string(),
  does: z.string(),
  next: z.array(stepEdgeSchema),
  status: stepStatusSchema,
  session: z.enum(["new", "reuse", "fork"]).nullable(),
  max: z.number().int().nonnegative().nullable(),
  stepRuns: z.array(stepRunSchema),
});

export const stepsOfRunSchema = z.strictObject({
  startedAt: z.string(),
  base: z.string().nullable(),
  steps: z.array(stepWithRunsSchema),
});

export const stepsOfRunReadSchema = stepsOfRunSchema.nullable();

export const flowRunStepReadSchema = z
  .strictObject({
    run: flowRunSchema,
    seq: z.number().int().nonnegative(),
    taskId: z.string(),
  })
  .nullable();

export const flowRunChangeSchema = z.strictObject({
  sessionId: z.string().nullable(),
  stepStartWaiting: z.boolean(),
});

export const flowFileExtensionSchema = z.enum([".yaml", ".yml"]);

export const flowEntrySchema = flowSummarySchema.extend({
  inputCount: z.number().int().nonnegative(),
  chain: z.array(z.string()),
  extension: flowFileExtensionSchema,
  isNew: z.boolean(),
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
]);

export const flowInputSchema = z.strictObject({
  name: z.string(),
  types: z.array(inputTypeSchema),
  required: z.boolean(),
  default: z.string().nullable(),
  label: z.string().nullable(),
  description: z.string().nullable(),
  options: z.array(z.string()),
  many: z.boolean(),
  min: z.number().nullable(),
  max: z.number().nullable(),
  suggests: z.boolean(),
  strict: z.boolean(),
  secret: z.boolean(),
  items: z.array(listedItemSchema).nullable(),
  budget: budgetSchema.nullable(),
});

export const flowDetailSchema = flowSummarySchema.extend({
  source: flowSourceSchema.nullable(),
  localChanges: localChangesSchema.nullable(),
  label: z.string(),
  path: z.string(),
  defaults: flowDefaultsSchema,
  inputs: z.array(flowInputSchema),
  steps: z.array(flowStepSchema),
  problemDetail: flowProblemDetailSchema.nullable(),
});

export const flowDetailReadSchema = flowDetailSchema.nullable();

export const flowCatalogChangeSchema = z.strictObject({});

export const startQuestionSchema = z.strictObject({
  level: flowLevelSchema.exclude(["personal"]),
  root: z.string(),
  script: z.string(),
  reason: z.enum(["new", "changed"]),
  fingerprint: z.string(),
  content: z.string(),
  diff: scriptDiffSchema.nullable(),
});

export const startCheckSchema = z.strictObject({
  flow: z.string().nullable(),
  refused: z.string().nullable(),
  missing: z.array(z.string()),
  secrets: z.array(startSecretSchema),
  signIns: z.array(startSignInSchema),
  questions: z.array(startQuestionSchema),
});

export const trustFlowInputSchema = prepareFlowInputSchema.extend({
  questions: z.array(startQuestionSchema),
});

export const stepHandledSchema = z.strictObject({
  handled: z.boolean(),
});

export const stepRerunSchema = z.strictObject({
  target: stepTargetSchema.nullable(),
});

export const flowTrustedSchema = z.strictObject({
  trusted: z.number().int().nonnegative(),
});

export const flowContract = {
  list: oc.input(listFlowsInputSchema).output(flowListSchema),
  run: oc.input(flowRunInputSchema).output(flowRunReadSchema),
  taskRuns: oc.input(taskRunsInputSchema).output(taskRunsSchema),
  next: oc.input(nextStepInputSchema).output(flowRunSchema),
  runStep: oc.input(runStepInputSchema).output(flowRunStepReadSchema),
  stepsOfRun: oc.input(stepsOfRunInputSchema).output(stepsOfRunReadSchema),
  enterOutput: oc.input(enterOutputInputSchema).output(stepHandledSchema),
  rerunStep: oc.input(runStepInputSchema).output(stepRerunSchema),
  oneMoreRound: oc.input(runStepInputSchema).output(stepRerunSchema),
  answerStep: oc.input(answerStepInputSchema).output(stepHandledSchema),
  approveStep: oc.input(runStepInputSchema).output(stepRerunSchema),
  rejectStep: oc.input(runStepInputSchema).output(stepHandledSchema),
  skipStep: oc.input(runStepInputSchema).output(stepRerunSchema),
  restartRun: oc.input(restartRunInputSchema).output(stepRerunSchema),
  pauseRun: oc.input(runInputSchema).output(stepHandledSchema),
  resumeRun: oc.input(runInputSchema).output(stepRerunSchema),
  runAgainView: oc.input(runAgainTargetSchema).output(runAgainViewSchema),
  runAgain: oc.input(runAgainInputSchema).output(stepRerunSchema),
  stopRun: oc.input(runInputSchema).output(stepHandledSchema),
  watchRuns: oc.output(eventIterator(flowRunChangeSchema)),
  groups: oc.output(flowGroupsSchema),
  get: oc.input(flowIdInputSchema).output(flowDetailReadSchema),
  open: oc.input(flowIdInputSchema).output(flowOpenedSchema),
  watchCatalog: oc.output(eventIterator(flowCatalogChangeSchema)),
  prepare: oc.input(prepareFlowInputSchema).output(startCheckSchema),
  discardLocal: oc.input(flowIdInputSchema).output(localDiscardedSchema),
  createFile: oc.input(createFlowFileInputSchema).output(flowFileCreatedSchema),
  newFlow: oc.input(flowIdInputSchema).output(newFlowReadSchema),
  changes: oc.input(flowIdInputSchema).output(flowChangesReadSchema),
  discardNew: oc.input(flowIdInputSchema).output(localDiscardedSchema),
  trust: oc.input(trustFlowInputSchema).output(flowTrustedSchema),
  suggest: oc.input(suggestInputSchema).output(flowSuggestedSchema),
  trustSuggest: oc.input(trustSuggestInputSchema).output(suggestTrustedSchema),
};

export type RunStatus = z.infer<typeof runStatusSchema>;
export type FlowRunStep = z.infer<typeof flowRunStepSchema>;
export type StepStatus = z.infer<typeof stepStatusSchema>;
export type FlowRunSkillStep = z.infer<typeof flowRunSkillStepSchema>;
export type FlowRunScriptStep = z.infer<typeof flowRunScriptStepSchema>;
export type FlowRunAskStep = z.infer<typeof flowRunAskStepSchema>;
export type AskField = z.infer<typeof askFieldSchema>;
export type Suspension = z.infer<typeof suspensionSchema>;
export type AskSuspension = z.infer<typeof askSuspensionSchema>;
export type ApprovalSuspension = z.infer<typeof approvalSuspensionSchema>;
export type ChoiceSuspension = z.infer<typeof choiceSuspensionSchema>;
export type FlowRunChooseStep = z.infer<typeof flowRunChooseStepSchema>;
export type RecordedAnswer = z.infer<typeof recordedAnswerSchema>;
export type ListFlowsInput = z.infer<typeof listFlowsInputSchema>;
export type FlowSummary = z.infer<typeof flowSummarySchema>;
export type FlowList = z.infer<typeof flowListSchema>;
export type FlowRunInput = z.infer<typeof flowRunInputSchema>;
export type NextStepInput = z.infer<typeof nextStepInputSchema>;
export type FlowRun = z.infer<typeof flowRunSchema>;
export type RouteStop = z.infer<typeof routeStopSchema>;
export type AnswerStop = z.infer<typeof answerStopSchema>;
export type LimitStop = z.infer<typeof limitStopSchema>;
export type FailedStop = z.infer<typeof failedStopSchema>;
export type NeedsStop = z.infer<typeof needsStopSchema>;
export type PausedStop = z.infer<typeof pausedStopSchema>;
export type AnswerStepInput = z.infer<typeof answerStepInputSchema>;
export type FlowRunRead = z.infer<typeof flowRunReadSchema>;
export type TaskRunsInput = z.infer<typeof taskRunsInputSchema>;
export type TaskRun = z.infer<typeof taskRunSchema>;
export type TaskRunStep = z.infer<typeof taskRunStepSchema>;
export type RunItem = z.infer<typeof runItemSchema>;
export type Budget = z.infer<typeof budgetSchema>;
export type StepsOfRunInput = z.infer<typeof stepsOfRunInputSchema>;
export type StepRun = z.infer<typeof stepRunSchema>;
export type StepEdge = z.infer<typeof stepEdgeSchema>;
export type StepWithRuns = z.infer<typeof stepWithRunsSchema>;
export type StepsOfRun = z.infer<typeof stepsOfRunSchema>;
export type StepsOfRunRead = z.infer<typeof stepsOfRunReadSchema>;
export type TaskRuns = z.infer<typeof taskRunsSchema>;
export type StepTarget = z.infer<typeof stepTargetSchema>;
export type SessionTarget = z.infer<typeof sessionTargetSchema>;
export type StepRunTarget = z.infer<typeof stepRunTargetSchema>;
export type RunStepInput = z.infer<typeof runStepInputSchema>;
export type RunInput = z.infer<typeof runInputSchema>;
export type RestartRunInput = z.infer<typeof restartRunInputSchema>;
export type RunAgainTarget = z.infer<typeof runAgainTargetSchema>;
export type RunAgainInput = z.infer<typeof runAgainInputSchema>;
export type CheckedVariant = z.infer<typeof checkedVariantSchema>;
export type AbAgain = z.infer<typeof abAgainSchema>;
export type AbAgainView = z.infer<typeof abAgainViewSchema>;
export type RunAgainView = z.infer<typeof runAgainViewSchema>;
export type EnterOutputInput = z.infer<typeof enterOutputInputSchema>;
export type FlowRunStepRead = z.infer<typeof flowRunStepReadSchema>;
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
export type FlowStepEdge = z.infer<typeof flowStepEdgeSchema>;
export type FlowInput = z.infer<typeof flowInputSchema>;
export type InputType = z.infer<typeof inputTypeSchema>;
export type FilledInputs = z.infer<typeof filledInputsSchema>;
export type FlowFileExtension = z.infer<typeof flowFileExtensionSchema>;
export type FlowOpened = z.infer<typeof flowOpenedSchema>;
export type FlowCatalogChange = z.infer<typeof flowCatalogChangeSchema>;
export type PrepareFlowInput = z.infer<typeof prepareFlowInputSchema>;
export type StartQuestion = z.infer<typeof startQuestionSchema>;
export type StartCheck = z.infer<typeof startCheckSchema>;
export type TrustFlowInput = z.infer<typeof trustFlowInputSchema>;
export type FlowTrusted = z.infer<typeof flowTrustedSchema>;
export type StepHandled = z.infer<typeof stepHandledSchema>;
export type StepRerun = z.infer<typeof stepRerunSchema>;
export type FlowSource = z.infer<typeof flowSourceSchema>;
export type LaunchFrom = z.infer<typeof launchFromSchema>;
export type LocalCopy = z.infer<typeof localCopySchema>;
export type LocalFile = z.infer<typeof localFileSchema>;
export type LocalChanges = z.infer<typeof localChangesSchema>;
export type LocalDiscarded = z.infer<typeof localDiscardedSchema>;
export type SourceLine = z.infer<typeof sourceLineSchema>;
export type ProblemPlace = z.infer<typeof problemPlaceSchema>;
export type FlowProblemDetail = z.infer<typeof flowProblemDetailSchema>;
export type NewFlowLevel = z.infer<typeof newFlowLevelSchema>;
export type NewFlow = z.infer<typeof newFlowSchema>;
export type NewFlowRead = z.infer<typeof newFlowReadSchema>;
export type FlowFileCreated = z.infer<typeof flowFileCreatedSchema>;
export type CreateFlowFileInput = z.infer<typeof createFlowFileInputSchema>;
export type FlowChanges = z.infer<typeof flowChangesSchema>;
export type FlowChangesRead = z.infer<typeof flowChangesReadSchema>;
export type FlowComparison = z.infer<typeof flowComparisonSchema>;
export type LastFlowChange = z.infer<typeof lastFlowChangeSchema>;
export type ChangedStep = z.infer<typeof changedStepSchema>;
export type ChangedEdge = z.infer<typeof changedEdgeSchema>;
