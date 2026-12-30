import { eventIterator, oc } from "@orpc/contract";
import { z } from "zod";

import { startRefSchema } from "./repo.contract.js";
import { SUGGEST_QUERY_MAX_LENGTH } from "./task-title.js";

export const scriptNameSchema = z.enum(["launch", "teardown"]);

export const scriptRunStatusSchema = z.enum([
  "idle",
  "starting",
  "waiting",
  "declined",
  "running",
  "passed",
  "failed",
  "absent",
]);

export const scriptFailureSchema = z.enum([
  "exit",
  "signal",
  "spawn",
  "prepare",
  "unreadable",
  "interrupted",
  "stopped",
]);

export const scriptLogLineSchema = z.strictObject({
  n: z.number().int(),
  stream: z.enum(["out", "err"]),
  text: z.string(),
});

export const scriptDiffLineSchema = z.strictObject({
  change: z.enum(["same", "added", "removed"]),
  before: z.number().int().nullable(),
  after: z.number().int().nullable(),
  text: z.string(),
});

export const scriptDiffSchema = z.strictObject({
  added: z.number().int(),
  removed: z.number().int(),
  lines: z.array(scriptDiffLineSchema),
});

export const trustQuestionSchema = z.strictObject({
  kind: z.enum(["first", "new", "changed"]),
  fingerprint: z.string(),
  lineCount: z.number().int(),
  content: z.string(),
  diff: scriptDiffSchema.nullable(),
});

export const scriptRunEndSchema = z.strictObject({
  failure: scriptFailureSchema.nullable(),
  exitCode: z.number().int().nullable(),
  signal: z.string().nullable(),
  startedAt: z.string().nullable(),
  endedAt: z.string().nullable(),
  pathSeen: z.string().nullable(),
});

export const scriptRunStateSchema = z.strictObject({
  status: scriptRunStatusSchema,
  question: trustQuestionSchema.nullable(),
  runningSince: z.string().nullable(),
  end: scriptRunEndSchema.nullable(),
});

export const scriptRunSchema = z.strictObject({
  taskId: z.uuid(),
  script: scriptNameSchema,
  repoName: z.string(),
  worktree: z.string(),
  file: z.string(),
  port: z.number().int().nullable(),
  state: scriptRunStateSchema,
  lines: z.array(scriptLogLineSchema),
  dropped: z.number().int(),
  next: z.number().int(),
});

export const scriptRunChangeSchema = z.strictObject({
  state: scriptRunStateSchema.nullable(),
  port: z.number().int().nullable(),
  lines: z.array(scriptLogLineSchema),
  dropped: z.number().int(),
  next: z.number().int(),
});

export const liveScriptSchema = z.strictObject({
  id: z.string(),
  taskId: z.string(),
  script: z.string(),
});

export const liveScriptsSchema = z.strictObject({
  scripts: z.array(liveScriptSchema),
});

export const scriptInputSchema = z.object({
  taskId: z.uuid(),
  script: scriptNameSchema,
});

export const watchScriptRunInputSchema = z.object({
  taskId: z.uuid(),
  script: scriptNameSchema,
  after: z.number().int().min(0),
});

export const trustScriptInputSchema = z.object({
  taskId: z.uuid(),
  script: scriptNameSchema,
  fingerprint: z.string().min(1),
});

export const trustedRepoScriptSchema = z.strictObject({
  script: scriptNameSchema,
  file: z.string(),
});

export const trustedRepoSchema = z.strictObject({
  repoId: z.uuid(),
  name: z.string(),
  scripts: z.array(trustedRepoScriptSchema),
  flowScripts: z.array(z.string()),
  flows: z.array(z.string()),
  tools: z.array(z.string()),
  mcpServers: z.array(z.string()),
});

export const trustedReposSchema = z.strictObject({
  repos: z.array(trustedRepoSchema),
  personalFlows: z.array(z.string()),
  personalTools: z.array(z.string()),
  personalMcpServers: z.array(z.string()),
  portRangeSize: z.number().int(),
});

export const revokeTrustInputSchema = z.object({
  repoId: z.uuid().nullable(),
});

export const scriptDoneSchema = z.null();

export const stepScriptEndingSchema = z.enum([
  "code",
  "signal",
  "timeout",
  "changed",
  "untrusted",
  "worktree-failed",
  "interrupted",
  "stopped",
  "budget",
]);

export const stepScriptRunSchema = z.strictObject({
  id: z.string(),
  runId: z.string(),
  seq: z.number().int().nonnegative(),
  attempt: z.number().int().nonnegative(),
  script: z.string(),
  status: z.enum(["running", "success", "failed"]),
  starting: z.boolean(),
  ending: stepScriptEndingSchema.nullable(),
  exitCode: z.number().int().nullable(),
  signal: z.string().nullable(),
  pathSeen: z.string().nullable(),
  missingCommand: z.string().nullable(),
  log: z.strictObject({
    lines: z.array(scriptLogLineSchema),
    dropped: z.number().int(),
    next: z.number().int(),
  }),
  diff: scriptDiffSchema.nullable(),
  startedAt: z.string(),
  endedAt: z.string().nullable(),
  worktree: z.string().nullable(),
  port: z.number().int().nullable(),
});

export const stepScriptReadSchema = stepScriptRunSchema.nullable();

export const stepScriptInputSchema = z.object({
  runId: z.string().min(1),
  seq: z.number().int().min(0),
  attempt: z.number().int().min(0).nullable(),
});

export const watchStepScriptInputSchema = stepScriptInputSchema.extend({
  after: z.number().int().min(0),
});

export const stepScriptRunsInputSchema = z.object({
  runId: z.string().min(1),
});

export const stepScriptRunRowSchema = z.strictObject({
  seq: z.number().int().nonnegative(),
  attempt: z.number().int().nonnegative(),
  ending: stepScriptEndingSchema.nullable(),
  exitCode: z.number().int().nullable(),
  startedAt: z.string(),
  endedAt: z.string().nullable(),
});

export const stepScriptRunsSchema = z.strictObject({
  runs: z.array(stepScriptRunRowSchema),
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

export const suggestInputSchema = z.object({
  repoId: z.uuid(),
  startRef: startRefSchema,
  flow: z.string().min(1),
  input: z.string().min(1),
  query: z.string().max(SUGGEST_QUERY_MAX_LENGTH),
});

export const flowSuggestedSchema = z.strictObject({
  answer: suggestAnswerSchema.nullable(),
});

export const outputTypeSchema = z.enum(["url", "text", "file", "summary"]);

export const stepOutputSchema = z.strictObject({
  key: z.string(),
  value: z.string(),
  type: outputTypeSchema,
  refresh: z.string().nullable(),
  show: z.boolean(),
});

export const taskOutputSchema = stepOutputSchema.extend({
  seq: z.number().int().nonnegative(),
  stepId: z.string(),
  stepIndex: z.number().int().nonnegative(),
});

export const refreshOutputInputSchema = z.object({
  runId: z.string().min(1),
  seq: z.number().int().min(0),
  key: z.string().min(1),
});

export const outputToneSchema = z.enum(["ok", "warn", "bad", "neutral"]);

export const outputStateSchema = z.strictObject({
  label: z.string(),
  state: z.string().nullable(),
  tone: outputToneSchema,
  checks: z
    .strictObject({
      passed: z.number().int().nonnegative(),
      running: z.number().int().nonnegative(),
      failed: z.number().int().nonnegative(),
    })
    .nullable(),
  rows: z.array(
    z.strictObject({
      label: z.string(),
      value: z.string().nullable(),
      tone: outputToneSchema.nullable(),
    }),
  ),
});

export const outputRefreshAnswerSchema = z.discriminatedUnion("kind", [
  z.strictObject({
    kind: z.literal("state"),
    state: outputStateSchema,
    at: z.string(),
  }),
  z.strictObject({
    kind: z.literal("failed"),
    reason: z.enum([
      "changed",
      "untrusted",
      "no-worktree",
      "timed-out",
      "too-big",
      "exited",
      "invalid",
    ]),
    last: outputStateSchema.nullable(),
    lastAt: z.string().nullable(),
  }),
]);

export const outputRefreshedSchema = z.strictObject({
  answer: outputRefreshAnswerSchema.nullable(),
});

export const stepTestTargetSchema = z.object({
  flowId: z.string().min(1),
  stepId: z.string().min(1),
});

export const stepTestPlaceSchema = stepTestTargetSchema.extend({
  orgId: z.uuid().nullable(),
});

export const testStepInputSchema = stepTestPlaceSchema.extend({
  inputs: z.record(z.string(), z.string()).nullable(),
});

export const stepTestFailureSchema = z.discriminatedUnion("kind", [
  z.strictObject({ kind: z.literal("untrusted") }),
  z.strictObject({ kind: z.literal("changed") }),
  z.strictObject({
    kind: z.literal("secrets"),
    missing: z.array(z.string()),
    unreadable: z.boolean(),
  }),
  z.strictObject({ kind: z.literal("worktree") }),
  z.strictObject({ kind: z.literal("timeout") }),
]);

export const stepTestFromSchema = z.discriminatedUnion("kind", [
  z.strictObject({ kind: z.literal("run"), at: z.string() }),
  z.strictObject({ kind: z.literal("example") }),
]);

export const stepTestInputValueSchema = z.strictObject({
  name: z.string(),
  value: z.string(),
  secret: z.boolean(),
});

export const stepTestSchema = z.strictObject({
  flowId: z.string(),
  stepId: z.string(),
  script: z.string(),
  status: z.enum(["running", "passed", "failed"]),
  failure: stepTestFailureSchema.nullable(),
  inputs: z.array(stepTestInputValueSchema),
  argument: z.string(),
  from: stepTestFromSchema,
  secrets: z.array(z.string()),
  startedAt: z.string(),
  durationMs: z.number().int().nonnegative().nullable(),
  exitCode: z.number().int().nullable(),
  signal: z.string().nullable(),
  log: z.strictObject({
    lines: z.array(scriptLogLineSchema),
    dropped: z.number().int(),
  }),
  outputs: z.array(z.strictObject({ key: z.string(), value: z.string() })),
});

export const stepTestReadSchema = z.strictObject({
  test: stepTestSchema.nullable(),
});

export const scriptContract = {
  get: oc.input(scriptInputSchema).output(scriptRunSchema),
  watchRun: oc
    .input(watchScriptRunInputSchema)
    .output(eventIterator(scriptRunChangeSchema)),
  run: oc.input(scriptInputSchema).output(scriptRunSchema),
  trust: oc.input(trustScriptInputSchema).output(scriptRunSchema),
  decline: oc.input(scriptInputSchema).output(scriptRunSchema),
  stop: oc.input(scriptInputSchema).output(scriptRunSchema),
  watchLive: oc.output(eventIterator(liveScriptsSchema)),
  trusted: oc.output(trustedReposSchema),
  revoke: oc.input(revokeTrustInputSchema).output(scriptDoneSchema),
  step: oc.input(stepScriptInputSchema).output(stepScriptReadSchema),
  runs: oc.input(stepScriptRunsInputSchema).output(stepScriptRunsSchema),
  watchStep: oc
    .input(watchStepScriptInputSchema)
    .output(eventIterator(stepScriptRunSchema)),
  testStep: oc.input(testStepInputSchema).output(stepTestSchema),
  stepTest: oc.input(stepTestTargetSchema).output(stepTestReadSchema),
  watchStepTest: oc
    .input(stepTestTargetSchema)
    .output(eventIterator(stepTestSchema)),
  refreshOutput: oc
    .input(refreshOutputInputSchema)
    .output(outputRefreshedSchema),
};

export type ScriptName = z.infer<typeof scriptNameSchema>;
export type ScriptRunStatus = z.infer<typeof scriptRunStatusSchema>;
export type ScriptFailure = z.infer<typeof scriptFailureSchema>;
export type ScriptLogLine = z.infer<typeof scriptLogLineSchema>;
export type ScriptDiffLine = z.infer<typeof scriptDiffLineSchema>;
export type ScriptDiff = z.infer<typeof scriptDiffSchema>;
export type TrustQuestion = z.infer<typeof trustQuestionSchema>;
export type ScriptRunEnd = z.infer<typeof scriptRunEndSchema>;
export type ScriptRunState = z.infer<typeof scriptRunStateSchema>;
export type ScriptRun = z.infer<typeof scriptRunSchema>;
export type ScriptRunChange = z.infer<typeof scriptRunChangeSchema>;
export type LiveScript = z.infer<typeof liveScriptSchema>;
export type LiveScripts = z.infer<typeof liveScriptsSchema>;
export type ScriptInput = z.infer<typeof scriptInputSchema>;
export type WatchScriptRunInput = z.infer<typeof watchScriptRunInputSchema>;
export type TrustScriptInput = z.infer<typeof trustScriptInputSchema>;
export type TrustedRepoScript = z.infer<typeof trustedRepoScriptSchema>;
export type TrustedRepo = z.infer<typeof trustedRepoSchema>;
export type TrustedRepos = z.infer<typeof trustedReposSchema>;
export type RevokeTrustInput = z.infer<typeof revokeTrustInputSchema>;
export type ScriptDone = z.infer<typeof scriptDoneSchema>;
export type StepScriptRun = z.infer<typeof stepScriptRunSchema>;
export type StepScriptRead = z.infer<typeof stepScriptReadSchema>;
export type StepScriptInput = z.infer<typeof stepScriptInputSchema>;
export type StepScriptRunsInput = z.infer<typeof stepScriptRunsInputSchema>;
export type StepScriptRunRow = z.infer<typeof stepScriptRunRowSchema>;
export type StepScriptRuns = z.infer<typeof stepScriptRunsSchema>;
export type Suggestion = z.infer<typeof suggestionSchema>;
export type SuggestAnswer = z.infer<typeof suggestAnswerSchema>;
export type SuggestedAnswer = z.infer<typeof suggestedAnswerSchema>;
export type UntrustedAnswer = z.infer<typeof untrustedAnswerSchema>;
export type FailedAnswer = z.infer<typeof failedAnswerSchema>;
export type SuggestInput = z.infer<typeof suggestInputSchema>;
export type FlowSuggested = z.infer<typeof flowSuggestedSchema>;
export type OutputType = z.infer<typeof outputTypeSchema>;
export type StepOutput = z.infer<typeof stepOutputSchema>;
export type TaskOutput = z.infer<typeof taskOutputSchema>;
export type RefreshOutputInput = z.infer<typeof refreshOutputInputSchema>;
export type OutputTone = z.infer<typeof outputToneSchema>;
export type OutputState = z.infer<typeof outputStateSchema>;
export type OutputRefreshAnswer = z.infer<typeof outputRefreshAnswerSchema>;
export type OutputRefreshed = z.infer<typeof outputRefreshedSchema>;
export type StepTestTarget = z.infer<typeof stepTestTargetSchema>;
export type StepTestPlace = z.infer<typeof stepTestPlaceSchema>;
export type TestStepInput = z.infer<typeof testStepInputSchema>;
export type StepTestFailure = z.infer<typeof stepTestFailureSchema>;
export type StepTestFrom = z.infer<typeof stepTestFromSchema>;
export type StepTestInputValue = z.infer<typeof stepTestInputValueSchema>;
export type StepTest = z.infer<typeof stepTestSchema>;
export type StepTestRead = z.infer<typeof stepTestReadSchema>;
