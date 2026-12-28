import { z } from "zod";

import { TASK_RUNS_AT_MOST } from "./task-title.js";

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

const skillVersionSchema = z.strictObject({
  skill: z.string(),
  level: z.enum(["organisation", "project", "personal"]),
  digest: z.string(),
});

export const flowRunSkillStepSchema = z.strictObject({
  kind: z.literal("skill"),
  id: z.string(),
  skill: z.string(),
  version: skillVersionSchema.nullable(),
  args: z.string().nullable(),
  prompt: z.string(),
  transition: transitionSchema,
  status: stepStatusSchema,
  round: z.number().int().nonnegative(),
});

export const flowRunWorkflowStepSchema = z.strictObject({
  kind: z.literal("workflow"),
  workflow: z.string(),
  args: z.string().nullable(),
  prompt: z.string(),
  transition: z.literal("goes-on"),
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

export const flowRunToolStepSchema = z.strictObject({
  kind: z.literal("tool"),
  id: z.string(),
  tool: z.string(),
  with: z.record(z.string(), z.string()).nullable(),
  arguments: z.array(z.string()).nullable(),
  confirm: z.boolean(),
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
  variants: z.string(),
  transition: z.literal("goes-on"),
  status: stepStatusSchema,
  round: z.number().int().nonnegative(),
});

export const flowRunMergeStepSchema = z.strictObject({
  kind: z.literal("merge"),
  id: z.string(),
  transition: z.literal("goes-on"),
  status: stepStatusSchema,
  round: z.number().int().nonnegative(),
});

export const flowRunFlowStepSchema = z.strictObject({
  kind: z.literal("flow"),
  id: z.string(),
  flow: z.string(),
  foreach: z.boolean(),
  transition: z.literal("goes-on"),
  outputs: z.record(z.string(), z.string()),
  status: stepStatusSchema,
  round: z.number().int().nonnegative(),
});

export const flowRunStepSchema = z.discriminatedUnion("kind", [
  flowRunSkillStepSchema,
  flowRunWorkflowStepSchema,
  flowRunScriptStepSchema,
  flowRunToolStepSchema,
  flowRunAskStepSchema,
  flowRunChooseStepSchema,
  flowRunMergeStepSchema,
  flowRunFlowStepSchema,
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

export const agentNameSchema = z.string();

export const runItemSchema = z.strictObject({
  index: z.number().int().nonnegative(),
  count: z.number().int().positive(),
  label: z.string(),
});

const variantSchema = z.strictObject({
  label: z.string(),
  kind: z.enum(["skill", "script", "flow", "workflow", "tool"]),
  agent: agentNameSchema.nullable(),
  flow: z.string().nullable(),
  stepCount: z.number().int().nonnegative().nullable(),
  durationMs: z.number().int().nonnegative().nullable(),
  rank: z.number().int().positive().nullable(),
  score: z.number().nullable(),
  why: z.array(z.string()),
  dir: z.string().nullable(),
  ruledOut: z.enum(["failed", "skipped"]).nullable(),
});

export const budgetSchema = z.strictObject({
  minutes: z.number().int().positive().nullable(),
  tokens: z.number().int().positive().nullable(),
});

export const taskRunsInputSchema = z.object({
  taskIds: z.array(z.uuid()).max(TASK_RUNS_AT_MOST),
});

export const stepsOfRunInputSchema = z.object({ runId: z.string().min(1) });

export const runLaneSchema = z.strictObject({
  worktree: z.string().nullable(),
  port: z.number().int().nonnegative().nullable(),
});

const versionStateSchema = z.enum(["changed", "deleted"]);

export const chosenVersionSchema = z.enum(["before", "lane", "as-is"]);

const mergedSideSchema = z.discriminatedUnion("kind", [
  z.strictObject({ kind: z.literal("task") }),
  z.strictObject({ kind: z.literal("lane"), lane: z.string() }),
]);

const unmarkedConflictSchema = z.strictObject({
  path: z.string(),
  names: z.array(z.string()),
  versions: z
    .strictObject({ before: versionStateSchema, lane: versionStateSchema })
    .nullable(),
  from: mergedSideSchema.nullable(),
  edited: z.boolean(),
  chosen: chosenVersionSchema.nullable(),
});

export const laneMergeSchema = z.strictObject({
  lane: z.string(),
  outcome: z.enum(["merged", "conflict", "left-out"]),
  paths: z.array(z.string()),
  hunks: z.number().int().nonnegative(),
  unmarked: z.array(unmarkedConflictSchema),
});

export const mergeConflictSchema = z.strictObject({
  seq: z.number().int().nonnegative(),
  lane: z.string(),
  leavable: z.boolean(),
});

export const mergeAgentSchema = z.strictObject({
  seq: z.number().int().nonnegative(),
  sessionId: z.string().nullable(),
  review: z.boolean(),
  paths: z.array(z.string()),
  hunks: z.number().int().nonnegative(),
  runsOnce: z.boolean(),
});

export const stepAgentSchema = z.strictObject({
  does: z.string(),
  model: z.string(),
  effort: z.string(),
});

export const runMergeSchema = z.strictObject({
  phase: z.enum(["checking", "merging", "resolving", "held", "done"]),
  lanes: z.array(laneMergeSchema),
  next: z.strictObject({ id: z.string(), does: z.string() }).nullable(),
  failure: z
    .enum(["conflict", "git", "markers", "agent", "documents", "choice"])
    .nullable(),
  resolve: z.strictObject({
    agent: agentNameSchema.nullable(),
    model: z.string(),
    effort: z.string(),
    always: z.boolean(),
  }),
  agent: mergeAgentSchema.nullable(),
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
  worktree: z.string().nullable(),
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

export type FlowRunSkillStep = z.infer<typeof flowRunSkillStepSchema>;
export type FlowRunWorkflowStep = z.infer<typeof flowRunWorkflowStepSchema>;
export type FlowRunScriptStep = z.infer<typeof flowRunScriptStepSchema>;
export type FlowRunToolStep = z.infer<typeof flowRunToolStepSchema>;
export type FlowRunAskStep = z.infer<typeof flowRunAskStepSchema>;
export type FlowRunChooseStep = z.infer<typeof flowRunChooseStepSchema>;
export type FlowRunMergeStep = z.infer<typeof flowRunMergeStepSchema>;
export type FlowRunFlowStep = z.infer<typeof flowRunFlowStepSchema>;
export type LaneMerge = z.infer<typeof laneMergeSchema>;
export type ChosenVersion = z.infer<typeof chosenVersionSchema>;
export type MergedSide = z.infer<typeof mergedSideSchema>;
export type UnmarkedConflict = z.infer<typeof unmarkedConflictSchema>;
export type MergeConflict = z.infer<typeof mergeConflictSchema>;
export type RunMerge = z.infer<typeof runMergeSchema>;
export type MergeAgent = z.infer<typeof mergeAgentSchema>;
export type StepAgent = z.infer<typeof stepAgentSchema>;

export const leaveLaneOutInputSchema = z.object({
  runId: z.string().min(1),
  seq: z.number().int().nonnegative(),
  lane: z.string().min(1),
});

export type LeaveLaneOutInput = z.infer<typeof leaveLaneOutInputSchema>;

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

export const subStepSchema = z.strictObject({
  seq: z.number().int().nonnegative(),
  stepId: z.string(),
  round: z.number().int().nonnegative(),
  looped: z.boolean(),
  status: runStatusSchema,
  target: stepTargetSchema,
  earlierSessionIds: z.array(z.string()),
  item: runItemSchema.nullable(),
  kept: z.boolean(),
  variants: z.array(runVariantSchema).nullable(),
  keepFailure: z.string().nullable(),
  lane: runLaneSchema.nullable(),
  workspace: z.enum(["shared", "own"]),
  merge: runMergeSchema.nullable(),
  join: z.enum(["winner", "all"]).nullable(),
  resolving: stepAgentSchema.nullable(),
  agent: agentNameSchema.nullable(),
  workflow: z.string().nullable(),
});

export const subFlowRunSchema = z.strictObject({
  runId: z.string(),
  flowName: z.string(),
  status: runStatusSchema,
  stop: routeStopSchema.nullable(),
  paused: z.boolean(),
  stepIndex: z.number().int().nonnegative(),
  stepCount: z.number().int().nonnegative(),
  steps: z.array(subStepSchema),
});

export const runParentSchema = z.strictObject({
  runId: z.string(),
  seq: z.number().int().nonnegative(),
  flowName: z.string(),
  stepId: z.string(),
  stepIndex: z.number().int().nonnegative(),
  stepCount: z.number().int().nonnegative(),
});

export const workflowStatusSchema = z.enum(["running", "done", "stopped"]);

export const workflowPhaseSchema = z.strictObject({
  index: z.number().int().nonnegative(),
  title: z.string(),
  status: workflowStatusSchema,
  agents: z.array(
    z.strictObject({ label: z.string(), status: workflowStatusSchema }),
  ),
});

export const workflowPhasesSchema = z.strictObject({
  phases: z.array(workflowPhaseSchema),
});

export type WorkflowStatus = z.infer<typeof workflowStatusSchema>;
export type WorkflowPhase = z.infer<typeof workflowPhaseSchema>;
export type WorkflowPhases = z.infer<typeof workflowPhasesSchema>;
