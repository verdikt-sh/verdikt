import { eventIterator, oc } from "@orpc/contract";
import { z } from "zod";

import { startSecretSchema } from "./flow-secret.contract.js";
import {
  effortSchema,
  modelSchema,
  permissionModeSchema,
} from "./preference.contract.js";
import { scriptDiffSchema } from "./script.contract.js";
import { PROMPT_MAX_LENGTH } from "./task-title.js";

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
  draft: z.boolean(),
});

export const flowListSchema = z.strictObject({
  flows: z.array(flowSummarySchema),
});

export const flowRunInputSchema = z.object({ sessionId: z.uuid() });

export const nextStepInputSchema = z.object({
  sessionId: z.uuid(),
  fromStep: z.number().int().min(0),
});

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

export const flowRunStepSchema = z.discriminatedUnion("kind", [
  flowRunSkillStepSchema,
  flowRunScriptStepSchema,
]);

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

export const enterOutputInputSchema = runStepInputSchema.extend({
  key: z.string().min(1),
  value: z.string().min(1),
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

export const routeStopSchema = z.discriminatedUnion("kind", [
  answerStopSchema,
  limitStopSchema,
]);

export const flowRunSchema = z.strictObject({
  runId: z.string(),
  status: runStatusSchema,
  flowName: z.string(),
  steps: z.array(flowRunStepSchema),
  seq: z.number().int().nonnegative(),
  stepIndex: z.number().int().nonnegative(),
  round: z.number().int().nonnegative(),
  missing: z.array(z.string()),
  stop: routeStopSchema.nullable(),
  done: z.boolean(),
  upcoming: z.number().int().nonnegative().nullable(),
  next: stepTargetSchema.nullable(),
});

export const flowRunReadSchema = flowRunSchema.nullable();

export const taskRunsInputSchema = z.object({
  taskIds: z.array(z.uuid()).max(1000),
});

export const runItemSchema = z.strictObject({
  index: z.number().int().nonnegative(),
  count: z.number().int().positive(),
  label: z.string(),
});

export const taskRunStepSchema = z.strictObject({
  seq: z.number().int().nonnegative(),
  stepId: z.string(),
  round: z.number().int().nonnegative(),
  looped: z.boolean(),
  status: runStatusSchema,
  target: stepTargetSchema,
  item: runItemSchema.nullable(),
});

export const taskRunSchema = z.strictObject({
  taskId: z.string(),
  runId: z.string(),
  flowName: z.string(),
  status: runStatusSchema,
  stepIndex: z.number().int().nonnegative(),
  stepCount: z.number().int().nonnegative(),
  steps: z.array(taskRunStepSchema),
});

export const taskRunsSchema = z.strictObject({
  runs: z.array(taskRunSchema),
});

export const stepsOfRunInputSchema = z.object({ runId: z.string().min(1) });

export const stepRunSchema = taskRunStepSchema.extend({
  answer: z.string().nullable(),
  startedAt: z.string(),
  endedAt: z.string().nullable(),
});

export const stepWithRunsSchema = z.strictObject({
  id: z.string(),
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
  chain: z.array(z.string()),
  extension: flowFileExtensionSchema,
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
  args: z.string().nullable(),
  description: z.string().nullable(),
  transition: transitionSchema,
  model: z.string().nullable(),
  effort: effortSchema.nullable(),
  problem: z.string().nullable(),
});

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

export const flowDetailSchema = flowSummarySchema.extend({
  editUrl: z.url().nullable(),
  source: flowSourceSchema.nullable(),
  label: z.string(),
  path: z.string(),
  defaults: flowDefaultsSchema,
  steps: z.array(flowStepSchema),
  problemDetail: flowProblemDetailSchema.nullable(),
});

export const flowDetailReadSchema = flowDetailSchema.nullable();

export const flowOpenedSchema = z.strictObject({
  name: z.string(),
  shown: z.string(),
});

export const flowCatalogChangeSchema = z.strictObject({});

export const prepareFlowInputSchema = z.object({
  repoId: z.uuid(),
  prompt: z.string().trim().min(1).max(PROMPT_MAX_LENGTH),
  model: modelSchema,
  effort: effortSchema,
  permissionMode: permissionModeSchema,
  fastMode: z.boolean(),
});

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

export const suggestInputSchema = z.object({
  repoId: z.uuid(),
  flow: z.string().min(1),
  input: z.string().min(1),
  query: z.string().max(1024),
});

export const trustSuggestInputSchema = z.object({
  repoId: z.uuid(),
  flow: z.string().min(1),
  input: z.string().min(1),
  fingerprint: z.string().min(1),
});

export const suggestionSchema = z.strictObject({
  value: z.string(),
  label: z.string(),
  url: z.string().nullable(),
});

export const suggestedAnswerSchema = z.strictObject({
  kind: z.literal("suggestions"),
  suggestions: z.array(suggestionSchema),
});

export const untrustedAnswerSchema = z.strictObject({
  kind: z.literal("untrusted"),
  script: z.string(),
  reason: z.enum(["new", "changed"]),
  fingerprint: z.string(),
  content: z.string(),
});

export const failedAnswerSchema = z.strictObject({
  kind: z.literal("failed"),
  reason: z.enum([
    "changed",
    "timed-out",
    "too-big",
    "exited",
    "invalid",
    "superseded",
  ]),
});

export const suggestAnswerSchema = z.discriminatedUnion("kind", [
  suggestedAnswerSchema,
  untrustedAnswerSchema,
  failedAnswerSchema,
]);

export const flowSuggestedSchema = z.strictObject({
  answer: suggestAnswerSchema.nullable(),
});

export const suggestTrustedSchema = z.strictObject({
  trusted: z.boolean(),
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
  watchRuns: oc.output(eventIterator(flowRunChangeSchema)),
  groups: oc.output(flowGroupsSchema),
  get: oc.input(flowIdInputSchema).output(flowDetailReadSchema),
  open: oc.input(flowIdInputSchema).output(flowOpenedSchema),
  watchCatalog: oc.output(eventIterator(flowCatalogChangeSchema)),
  prepare: oc.input(prepareFlowInputSchema).output(startCheckSchema),
  trust: oc.input(trustFlowInputSchema).output(flowTrustedSchema),
  suggest: oc.input(suggestInputSchema).output(flowSuggestedSchema),
  trustSuggest: oc.input(trustSuggestInputSchema).output(suggestTrustedSchema),
};

export type ListFlowsInput = z.infer<typeof listFlowsInputSchema>;
export type FlowSummary = z.infer<typeof flowSummarySchema>;
export type FlowList = z.infer<typeof flowListSchema>;
export type FlowRunInput = z.infer<typeof flowRunInputSchema>;
export type NextStepInput = z.infer<typeof nextStepInputSchema>;
export type RunStatus = z.infer<typeof runStatusSchema>;
export type FlowRun = z.infer<typeof flowRunSchema>;
export type FlowRunStep = z.infer<typeof flowRunStepSchema>;
export type StepStatus = z.infer<typeof stepStatusSchema>;
export type RouteStop = z.infer<typeof routeStopSchema>;
export type AnswerStop = z.infer<typeof answerStopSchema>;
export type LimitStop = z.infer<typeof limitStopSchema>;
export type FlowRunSkillStep = z.infer<typeof flowRunSkillStepSchema>;
export type FlowRunScriptStep = z.infer<typeof flowRunScriptStepSchema>;
export type FlowRunRead = z.infer<typeof flowRunReadSchema>;
export type TaskRunsInput = z.infer<typeof taskRunsInputSchema>;
export type TaskRun = z.infer<typeof taskRunSchema>;
export type TaskRunStep = z.infer<typeof taskRunStepSchema>;
export type RunItem = z.infer<typeof runItemSchema>;
export type StepsOfRunInput = z.infer<typeof stepsOfRunInputSchema>;
export type StepRun = z.infer<typeof stepRunSchema>;
export type StepWithRuns = z.infer<typeof stepWithRunsSchema>;
export type StepsOfRun = z.infer<typeof stepsOfRunSchema>;
export type StepsOfRunRead = z.infer<typeof stepsOfRunReadSchema>;
export type TaskRuns = z.infer<typeof taskRunsSchema>;
export type StepTarget = z.infer<typeof stepTargetSchema>;
export type SessionTarget = z.infer<typeof sessionTargetSchema>;
export type StepRunTarget = z.infer<typeof stepRunTargetSchema>;
export type RunStepInput = z.infer<typeof runStepInputSchema>;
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
export type FlowSource = z.infer<typeof flowSourceSchema>;
export type FlowDetailRead = z.infer<typeof flowDetailReadSchema>;
export type FlowStep = z.infer<typeof flowStepSchema>;
export type FlowFileExtension = z.infer<typeof flowFileExtensionSchema>;
export type SourceLine = z.infer<typeof sourceLineSchema>;
export type ProblemPlace = z.infer<typeof problemPlaceSchema>;
export type FlowProblemDetail = z.infer<typeof flowProblemDetailSchema>;
export type FlowOpened = z.infer<typeof flowOpenedSchema>;
export type FlowCatalogChange = z.infer<typeof flowCatalogChangeSchema>;
export type PrepareFlowInput = z.infer<typeof prepareFlowInputSchema>;
export type StartQuestion = z.infer<typeof startQuestionSchema>;
export type StartCheck = z.infer<typeof startCheckSchema>;
export type TrustFlowInput = z.infer<typeof trustFlowInputSchema>;
export type FlowTrusted = z.infer<typeof flowTrustedSchema>;
export type StepHandled = z.infer<typeof stepHandledSchema>;
export type StepRerun = z.infer<typeof stepRerunSchema>;
export type SuggestInput = z.infer<typeof suggestInputSchema>;
export type TrustSuggestInput = z.infer<typeof trustSuggestInputSchema>;
export type Suggestion = z.infer<typeof suggestionSchema>;
export type SuggestAnswer = z.infer<typeof suggestAnswerSchema>;
export type SuggestedAnswer = z.infer<typeof suggestedAnswerSchema>;
export type UntrustedAnswer = z.infer<typeof untrustedAnswerSchema>;
export type FailedAnswer = z.infer<typeof failedAnswerSchema>;
export type FlowSuggested = z.infer<typeof flowSuggestedSchema>;
export type SuggestTrusted = z.infer<typeof suggestTrustedSchema>;
