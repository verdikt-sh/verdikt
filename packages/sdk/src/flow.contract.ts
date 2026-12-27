import { eventIterator, oc } from "@orpc/contract";
import { z } from "zod";

import {
  addFlowExampleInputSchema,
  createFlowFileInputSchema,
  flowCatalogChangeSchema,
  flowExampleAddedSchema,
  flowExampleListSchema,
  flowFileCreatedSchema,
  flowPermissionSchema,
  listFlowExamplesInputSchema,
  flowIdInputSchema,
  flowOpenedSchema,
  flowProblemDetailSchema,
  flowSourceSchema,
  flowTrustedSchema,
  localChangesSchema,
  listedItemSchema,
  localCopySchema,
  discardFlowFilesInputSchema,
  flowDeletionReadSchema,
  localDiscardedSchema,
  findLaunchScriptInputSchema,
  launchScriptFoundSchema,
  prepareFlowInputSchema,
  flowLevelSchema,
  notReadyInSchema,
  offeredFlowLevelSchema,
  runAgainInputSchema,
  runAgainPreviewSchema,
  runAgainViewSchema,
  withoutToolsSchema,
  askToolsOfSchema,
  shownFlowTrustsSchema,
  startFlowTrustSchema,
  launchFromSchema,
  inputTypeSchema,
} from "./flow-local.js";
import {
  agentNameSchema,
  type answerStopSchema,
  type approvalSuspensionSchema,
  type askFieldSchema,
  type askSuspensionSchema,
  type choiceSuspensionSchema,
  type failedStopSchema,
  flowRunStepSchema,
  type limitStopSchema,
  leaveLaneOutInputSchema,
  mergeConflictSchema,
  type needsStopSchema,
  type pausedStopSchema,
  budgetSchema,
  routeStopSchema,
  type runItemSchema,
  type runLaneSchema,
  runParentSchema,
  runStatusSchema,
  stepsOfRunInputSchema,
  taskRunsInputSchema,
  recordedAnswerSchema,
  type sessionTargetSchema,
  type stepRunTargetSchema,
  type stepStatusSchema,
  stepTargetSchema,
  subFlowRunSchema,
  subStepSchema,
  suspensionSchema,
  workflowPhasesSchema,
} from "./flow-run-step.js";
import { startSecretSchema } from "./flow-secret.contract.js";
import {
  type flowComparisonSchema,
  flowChangesReadSchema,
  type flowChangesSchema,
  type flowStepEdgeSchema,
  flowChangesInputSchema,
  flowStepSchema,
  type stepAttemptSchema,
  type stepEdgeSchema,
  type stepRunSchema,
  type stepsOfRunSchema,
  stepsOfRunReadSchema,
  type stepWithRunsSchema,
} from "./flow-step.js";
import { startSignInSchema } from "./mcp-server.contract.js";
import { effortSchema } from "./preference.contract.js";
import { startAskSchema } from "./repo.contract.js";
import {
  flowSuggestedSchema,
  scriptDiffSchema,
  stepTestFromSchema,
  stepTestInputValueSchema,
  stepTestTargetSchema,
  suggestInputSchema,
  taskOutputSchema,
} from "./script.contract.js";
import { shownToolsSchema, startToolsSchema } from "./tool.contract.js";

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

export const launchAskSchema = z.enum(["inputs", "text", "nothing"]);

export const listFlowsInputSchema = startAskSchema.extend({ repoId: z.uuid() });

export const flowSummarySchema = z.strictObject({
  id: z.string(),
  token: z.string(),
  name: z.string(),
  description: z.string().nullable(),
  level: offeredFlowLevelSchema,
  repoPath: z.string().nullable(),
  stepCount: z.number().int().nonnegative(),
  launchAsk: launchAskSchema,
  inputs: z.array(flowInputSchema),
  onCheckout: z.boolean(),
  launchable: z.boolean(),
  problem: z.string().nullable(),
  local: localCopySchema.nullable(),
  deletedLocally: z.boolean(),
});

export const flowListSchema = z.strictObject({
  flows: z.array(flowSummarySchema),
});

export const flowRunInputSchema = z.object({ sessionId: z.uuid() });

export const nextStepInputSchema = z.object({
  sessionId: z.uuid(),
  fromStep: z.number().int().min(0),
});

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

export const skipStepInputSchema = runStepInputSchema.extend({
  to: z.string().min(1).nullable(),
});

export const skipTargetSchema = z.strictObject({
  to: z.string(),
  does: z.string().nullable(),
  stepIndex: z.number().int().nonnegative().nullable(),
  answers: z.array(z.string()),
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
  conflict: mergeConflictSchema.nullable(),
  suspension: suspensionSchema.nullable(),
  answer: recordedAnswerSchema.nullable(),
  done: z.boolean(),
  upcoming: z.number().int().nonnegative().nullable(),
  next: stepTargetSchema.nullable(),
  parent: runParentSchema.nullable(),
  continues: z.boolean(),
  skipTo: z.array(skipTargetSchema).nullable(),
  reruns: z.array(z.string()),
});

export const runStopSchema = flowRunSchema.pick({ stop: true });

export const flowRunReadSchema = flowRunSchema.nullable();

export const taskRunStepSchema = subStepSchema.extend({
  sub: subFlowRunSchema.nullable(),
});

export const taskRunSchema = z.strictObject({
  taskId: z.string(),
  runId: z.string(),
  flowName: z.string(),
  number: z.number().int().positive(),
  keptFrom: z.number().int().positive().nullable(),
  numbered: z.boolean(),
  status: runStatusSchema,
  stop: routeStopSchema.nullable(),
  paused: z.boolean(),
  stepIndex: z.number().int().nonnegative(),
  stepCount: z.number().int().nonnegative(),
  steps: z.array(taskRunStepSchema),
  outputs: z.array(taskOutputSchema),
  agent: agentNameSchema,
});

export const taskRunsSchema = z.strictObject({
  runs: z.array(taskRunSchema),
});

export const flowRunStepReadSchema = z
  .strictObject({
    run: flowRunSchema,
    seq: z.number().int().nonnegative(),
    taskId: z.string(),
  })
  .nullable();

export const flowRunChangeSchema = z.strictObject({
  sessionId: z.string().nullable(),
});

export const flowFileExtensionSchema = z.enum([".yaml", ".yml"]);

export const flowEntrySchema = flowSummarySchema.extend({
  inputCount: z.number().int().nonnegative(),
  chain: z.array(
    z.strictObject({ label: z.string(), path: z.string().nullable() }),
  ),
  extension: flowFileExtensionSchema,
  notReadyIn: z.array(notReadyInSchema),
});

export const flowGroupSchema = z.strictObject({
  kind: offeredFlowLevelSchema,
  repoPath: z.string().nullable(),
  label: z.string(),
  path: z.string(),
  baseRefMissing: z.boolean(),
  flows: z.array(flowEntrySchema),
});

export const flowGroupsSchema = z.strictObject({
  groups: z.array(flowGroupSchema),
});

export const getFlowInputSchema = startAskSchema.extend({
  id: z.string().min(1),
  from: launchFromSchema,
});

export const flowDefaultsSchema = z.strictObject({
  model: z.string().nullable(),
  effort: effortSchema.nullable(),
  permissions: flowPermissionSchema.nullable(),
  trustTools: z.boolean(),
});

export const flowDetailSchema = flowSummarySchema.extend({
  source: flowSourceSchema.nullable(),
  localChanges: localChangesSchema.nullable(),
  deletable: z.boolean(),
  notReadyIn: z.array(notReadyInSchema),
  label: z.string(),
  path: z.string(),
  defaults: flowDefaultsSchema,
  steps: z.array(flowStepSchema),
  problemDetail: flowProblemDetailSchema.nullable(),
});

export const flowDetailReadSchema = flowDetailSchema.nullable();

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

export const startCheckSchema = z.strictObject({
  flow: z.string().nullable(),
  refused: z.string().nullable(),
  missing: z.array(z.string()),
  secrets: z.array(startSecretSchema),
  signIns: z.array(startSignInSchema),
  questions: z.array(startQuestionSchema),
  tools: startToolsSchema.nullable(),
  flowTrusts: z.array(startFlowTrustSchema),
});

export const trustFlowInputSchema = prepareFlowInputSchema.extend({
  questions: z.array(startQuestionSchema),
  tools: shownToolsSchema,
  flowTrusts: shownFlowTrustsSchema,
});

export const trustRunAgainInputSchema = runAgainInputSchema.extend({
  questions: z.array(startQuestionSchema),
  tools: shownToolsSchema,
  flowTrusts: shownFlowTrustsSchema,
});

export const startRunAgainInputSchema = runAgainInputSchema.extend({
  withoutTools: withoutToolsSchema,
  askToolsOf: askToolsOfSchema,
});

export const trustStepInputSchema = flowRunInputSchema.extend({
  questions: z.array(startQuestionSchema),
});

export const stepTestPreparedSchema = z.strictObject({
  script: z.string(),
  inputs: z.array(stepTestInputValueSchema),
  argument: z.string(),
  from: stepTestFromSchema,
  check: startCheckSchema,
});

export const stepTestPreparedReadSchema = stepTestPreparedSchema.nullable();

export const trustStepTestInputSchema = stepTestTargetSchema.extend({
  questions: z.array(startQuestionSchema),
});

export const stepHandledSchema = z.strictObject({
  handled: z.boolean(),
});

export const stepRerunSchema = z.strictObject({
  target: stepTargetSchema.nullable(),
});

export const flowContract = {
  list: oc.input(listFlowsInputSchema).output(flowListSchema),
  run: oc.input(flowRunInputSchema).output(flowRunReadSchema),
  taskRuns: oc.input(taskRunsInputSchema).output(taskRunsSchema),
  next: oc.input(nextStepInputSchema).output(flowRunSchema),
  runStep: oc.input(runStepInputSchema).output(flowRunStepReadSchema),
  stepsOfRun: oc.input(stepsOfRunInputSchema).output(stepsOfRunReadSchema),
  workflowPhases: oc.input(runStepInputSchema).output(workflowPhasesSchema),
  enterOutput: oc.input(enterOutputInputSchema).output(stepHandledSchema),
  rerunStep: oc.input(runStepInputSchema).output(stepRerunSchema),
  oneMoreRound: oc.input(runStepInputSchema).output(stepRerunSchema),
  answerStep: oc.input(answerStepInputSchema).output(stepHandledSchema),
  approveStep: oc.input(runStepInputSchema).output(stepRerunSchema),
  rejectStep: oc.input(runStepInputSchema).output(stepHandledSchema),
  continueStep: oc.input(runStepInputSchema).output(stepRerunSchema),
  skipStep: oc.input(skipStepInputSchema).output(stepRerunSchema),
  restartRun: oc.input(restartRunInputSchema).output(stepRerunSchema),
  pauseRun: oc.input(runInputSchema).output(stepHandledSchema),
  resumeRun: oc.input(runInputSchema).output(stepRerunSchema),
  runAgainView: oc.input(runAgainPreviewSchema).output(runAgainViewSchema),
  runAgain: oc.input(startRunAgainInputSchema).output(stepRerunSchema),
  prepareAgain: oc.input(runAgainInputSchema).output(startCheckSchema),
  trustAgain: oc.input(trustRunAgainInputSchema).output(flowTrustedSchema),
  prepareStep: oc.input(flowRunInputSchema).output(startCheckSchema),
  trustStep: oc.input(trustStepInputSchema).output(flowTrustedSchema),
  prepareStepTest: oc
    .input(stepTestTargetSchema)
    .output(stepTestPreparedReadSchema),
  trustStepTest: oc.input(trustStepTestInputSchema).output(flowTrustedSchema),
  stopRun: oc.input(runInputSchema).output(stepHandledSchema),
  leaveLaneOut: oc.input(leaveLaneOutInputSchema).output(stepHandledSchema),
  watchRuns: oc.output(eventIterator(flowRunChangeSchema)),
  groups: oc.output(flowGroupsSchema),
  get: oc.input(getFlowInputSchema).output(flowDetailReadSchema),
  open: oc.input(flowIdInputSchema).output(flowOpenedSchema),
  watchCatalog: oc.output(eventIterator(flowCatalogChangeSchema)),
  prepare: oc.input(prepareFlowInputSchema).output(startCheckSchema),
  findLaunchScript: oc
    .input(findLaunchScriptInputSchema)
    .output(launchScriptFoundSchema),
  discardLocal: oc
    .input(discardFlowFilesInputSchema)
    .output(localDiscardedSchema),
  createFile: oc.input(createFlowFileInputSchema).output(flowFileCreatedSchema),
  examples: oc.input(listFlowExamplesInputSchema).output(flowExampleListSchema),
  addExample: oc
    .input(addFlowExampleInputSchema)
    .output(flowExampleAddedSchema),
  changes: oc.input(flowChangesInputSchema).output(flowChangesReadSchema),
  deletion: oc.input(flowIdInputSchema).output(flowDeletionReadSchema),
  delete: oc.input(discardFlowFilesInputSchema).output(localDiscardedSchema),
  trust: oc.input(trustFlowInputSchema).output(flowTrustedSchema),
  suggest: oc.input(suggestInputSchema).output(flowSuggestedSchema),
};

export type RunStatus = z.infer<typeof runStatusSchema>;
export type AgentName = z.infer<typeof agentNameSchema>;
export type FlowRunStep = z.infer<typeof flowRunStepSchema>;
export type StepStatus = z.infer<typeof stepStatusSchema>;
export type AskField = z.infer<typeof askFieldSchema>;
export type Suspension = z.infer<typeof suspensionSchema>;
export type AskSuspension = z.infer<typeof askSuspensionSchema>;
export type ApprovalSuspension = z.infer<typeof approvalSuspensionSchema>;
export type ChoiceSuspension = z.infer<typeof choiceSuspensionSchema>;
export type RecordedAnswer = z.infer<typeof recordedAnswerSchema>;
export type ListFlowsInput = z.infer<typeof listFlowsInputSchema>;
export type FlowSummary = z.infer<typeof flowSummarySchema>;
export type FlowList = z.infer<typeof flowListSchema>;
export type FlowRunInput = z.infer<typeof flowRunInputSchema>;
export type NextStepInput = z.infer<typeof nextStepInputSchema>;
export type FlowRun = z.infer<typeof flowRunSchema>;
export type RouteStop = z.infer<typeof routeStopSchema>;
export type RunStop = z.infer<typeof runStopSchema>;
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
export type SubStep = z.infer<typeof subStepSchema>;
export type SubFlowRun = z.infer<typeof subFlowRunSchema>;
export type RunParent = z.infer<typeof runParentSchema>;
export type RunItem = z.infer<typeof runItemSchema>;
export type RunLane = z.infer<typeof runLaneSchema>;
export type Budget = z.infer<typeof budgetSchema>;
export type StepsOfRunInput = z.infer<typeof stepsOfRunInputSchema>;
export type StepAttempt = z.infer<typeof stepAttemptSchema>;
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
export type SkipStepInput = z.infer<typeof skipStepInputSchema>;
export type SkipTarget = z.infer<typeof skipTargetSchema>;
export type RunInput = z.infer<typeof runInputSchema>;
export type RestartRunInput = z.infer<typeof restartRunInputSchema>;
export type EnterOutputInput = z.infer<typeof enterOutputInputSchema>;
export type FlowRunStepRead = z.infer<typeof flowRunStepReadSchema>;
export type FlowRunChange = z.infer<typeof flowRunChangeSchema>;
export type FlowEntry = z.infer<typeof flowEntrySchema>;
export type FlowGroups = z.infer<typeof flowGroupsSchema>;
export type FlowGroup = z.infer<typeof flowGroupSchema>;
export type GetFlowInput = z.infer<typeof getFlowInputSchema>;
export type FlowPermission = z.infer<typeof flowPermissionSchema>;
export type FlowDefaults = z.infer<typeof flowDefaultsSchema>;
export type FlowDetail = z.infer<typeof flowDetailSchema>;
export type FlowDetailRead = z.infer<typeof flowDetailReadSchema>;
export type FlowStep = z.infer<typeof flowStepSchema>;
export type FlowStepEdge = z.infer<typeof flowStepEdgeSchema>;
export type FlowInput = z.infer<typeof flowInputSchema>;
export type FlowFileExtension = z.infer<typeof flowFileExtensionSchema>;
export type StartQuestion = z.infer<typeof startQuestionSchema>;
export type StartCheck = z.infer<typeof startCheckSchema>;
export type TrustFlowInput = z.infer<typeof trustFlowInputSchema>;
export type StartRunAgainInput = z.infer<typeof startRunAgainInputSchema>;
export type TrustRunAgainInput = z.infer<typeof trustRunAgainInputSchema>;
export type TrustStepInput = z.infer<typeof trustStepInputSchema>;
export type StepTestPrepared = z.infer<typeof stepTestPreparedSchema>;
export type StepTestPreparedRead = z.infer<typeof stepTestPreparedReadSchema>;
export type TrustStepTestInput = z.infer<typeof trustStepTestInputSchema>;
export type StepHandled = z.infer<typeof stepHandledSchema>;
export type StepRerun = z.infer<typeof stepRerunSchema>;
export type FlowChanges = z.infer<typeof flowChangesSchema>;
export type FlowChangesRead = z.infer<typeof flowChangesReadSchema>;
export type FlowComparison = z.infer<typeof flowComparisonSchema>;
export type FlowChangesInput = z.infer<typeof flowChangesInputSchema>;
