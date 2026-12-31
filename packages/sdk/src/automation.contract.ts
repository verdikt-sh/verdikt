import { eventIterator, oc } from "@orpc/contract";
import { z } from "zod";

import {
  offeredFlowLevelSchema,
  shownFlowTrustsSchema,
  startFlowTrustSchema,
  startQuestionSchema,
  toolLevelSchema,
  toolNameSchema,
} from "./flow-local.js";
import {
  agentIdSchema,
  effortSchema,
  modelSchema,
  permissionModeSchema,
} from "./preference.contract.js";
import { PROMPT_MAX_LENGTH } from "./task-title.js";
import {
  shownToolSchema,
  startToolSchema,
  toolTrustedSchema,
  trustToolInputSchema,
} from "./tool.contract.js";

export const schedulePartSchema = z.enum([
  "minute",
  "hour",
  "day-of-month",
  "month",
  "day-of-week",
]);

export const scheduleProblemSchema = z.strictObject({
  reason: z.enum(["fields", "nickname", "unreadable", "out-of-range", "never"]),
  part: schedulePartSchema.nullable(),
  value: z.string(),
});

export const automationInputFaultSchema = z.strictObject({
  name: z.string(),
  label: z.string().nullable(),
  kind: z.enum(["missing", "invalid", "unknown", "not-for-events"]),
});

export const automationPauseSchema = z.strictObject({
  reason: z.enum([
    "flow-missing",
    "flow-broken",
    "flow-on-checkout",
    "input-missing",
    "launch-text-missing",
    "repo-missing",
  ]),
  inputs: z.array(automationInputFaultSchema),
  problem: z.string().nullable(),
});

export const occurrenceHoldSchema = z.strictObject({
  reason: z.enum(["scripts", "command", "secret", "sign-in", "model", "error"]),
  scripts: z.array(
    z.strictObject({
      script: z.string(),
      reason: z.enum(["new", "changed"]),
    }),
  ),
  commands: z.array(z.string()),
  secrets: z.array(z.string()),
  servers: z.array(z.string()),
  problem: z.string().nullable(),
});

export const occurrenceStatusSchema = z.enum([
  "queued",
  "starting",
  "held",
  "missed",
  "skipped",
  "working",
  "waiting",
  "interrupted",
  "done",
  "failed",
  "canceled",
]);

export const triggerEventSchema = z.strictObject({
  id: z.uuid(),
  title: z.string(),
  by: z
    .strictObject({ id: z.string(), name: z.string().nullable() })
    .nullable(),
  at: z.string(),
});

export const triggerFailureSchema = z.strictObject({
  reason: z.enum(["offline", "down", "broken"]),
  since: z.string(),
  problem: z.string().nullable(),
});

export const triggerStopSchema = triggerFailureSchema.extend({
  reason: z.enum([
    "key-refused",
    "tool-missing",
    "tool-changed",
    "tool-untrusted",
    "secret-missing",
    "burst",
    "too-many-runs",
  ]),
});

export const triggerReadingSchema = z.strictObject({
  lookedAt: z.string().nullable(),
  nextLookAt: z.string().nullable(),
  failure: triggerFailureSchema.nullable(),
  stop: triggerStopSchema.nullable(),
  queued: z.number().int(),
  asked: z.number().int(),
});

export const occurrenceSchema = z.strictObject({
  id: z.uuid(),
  automationId: z.uuid(),
  automationName: z.string(),
  trigger: z.enum(["schedule", "catch-up", "manual", "event"]),
  event: triggerEventSchema.nullable(),
  scheduledFor: z.string().nullable(),
  namedAt: z.string(),
  status: occurrenceStatusSchema,
  skipReason: z
    .enum(["still-working", "by-you", "replaced", "paused", "unfit"])
    .nullable(),
  lateReason: z.enum(["asleep", "closed"]).nullable(),
  missed: z
    .strictObject({ count: z.number().int(), to: z.string() })
    .nullable(),
  hold: occurrenceHoldSchema.nullable(),
  task: z
    .strictObject({ id: z.uuid(), place: z.enum(["live", "archived"]) })
    .nullable(),
  step: z.number().int().nullable(),
  steps: z.number().int().nullable(),
  question: z.string().nullable(),
  failedStep: z
    .strictObject({ number: z.number().int(), name: z.string().nullable() })
    .nullable(),
  startedAt: z.string().nullable(),
  endedAt: z.string().nullable(),
});

export const occurrenceDetailSchema = z.strictObject({
  occurrence: occurrenceSchema.nullable(),
  questions: z.array(startQuestionSchema),
  tools: z.array(startToolSchema),
  flowTrusts: z.array(startFlowTrustSchema),
});

export const automationTriggerSchema = z.discriminatedUnion("kind", [
  z.strictObject({
    kind: z.literal("tool"),
    tool: z.strictObject({ level: toolLevelSchema, name: toolNameSchema }),
    values: z.record(z.string(), z.string().max(100_000)),
    whose: z.discriminatedUnion("kind", [
      z.strictObject({ kind: z.literal("mine") }),
      z.strictObject({
        kind: z.literal("chosen"),
        people: z.array(z.string().min(1)),
      }),
      z.strictObject({ kind: z.literal("everyone") }),
    ]),
    fills: z.strictObject({
      inputs: z.record(z.string(), z.string().min(1)),
      launchText: z.string().min(1).nullable(),
    }),
    everyMinutes: z.number().int().min(1).max(60),
  }),
]);

export const automationStartSchema = z.discriminatedUnion("kind", [
  z.strictObject({ kind: z.literal("schedule"), cron: z.string().max(200) }),
  automationTriggerSchema,
]);

export const automationSchema = z.strictObject({
  id: z.uuid(),
  name: z.string(),
  flow: z.strictObject({
    id: z.string().nullable(),
    level: offeredFlowLevelSchema,
    name: z.string(),
  }),
  repo: z.strictObject({
    id: z.uuid().nullable(),
    name: z.string(),
    remote: z.string().nullable(),
  }),
  starts: automationStartSchema,
  enabled: z.boolean(),
  pause: automationPauseSchema.nullable(),
  nextRunAt: z.string().nullable(),
  runsHere: z.boolean(),
  repoMissing: z.boolean(),
  missingSecrets: z.array(z.string()),
  reading: triggerReadingSchema.nullable(),
  lastRun: occurrenceSchema.nullable(),
  runs: z.array(occurrenceSchema),
});

export const automationAgentSchema = z.strictObject({
  id: agentIdSchema,
  model: modelSchema,
  effort: effortSchema,
  permissionMode: permissionModeSchema,
  fastMode: z.boolean(),
});

export const automationDetailSchema = z.strictObject({
  automation: automationSchema,
  launchText: z.string().nullable(),
  inputs: z.record(z.string(), z.string()),
  secretInputs: z.array(
    z.strictObject({ name: z.string(), kept: z.boolean() }),
  ),
  agent: automationAgentSchema.nullable(),
  needsEvent: z.boolean(),
  askedEvents: z.array(triggerEventSchema),
});

export const automationListInputSchema = z.strictObject({
  orgId: z.uuid().nullable(),
});

export const automationListSchema = z.strictObject({
  automations: z.array(automationSchema),
});

export const automationInputSchema = z.strictObject({ id: z.uuid() });

export const automationFieldsSchema = z.strictObject({
  name: z.string().max(1000),
  flow: z.strictObject({
    level: offeredFlowLevelSchema,
    name: z.string().min(1),
  }),
  repoId: z.uuid(),
  launchText: z.string().max(PROMPT_MAX_LENGTH).nullable(),
  inputs: z.record(z.string(), z.string().max(100_000)),
  agent: automationAgentSchema.optional(),
  starts: automationStartSchema,
});

export const createAutomationInputSchema = automationFieldsSchema.extend({
  orgId: z.uuid().nullable(),
});

export const updateAutomationInputSchema = automationFieldsSchema.extend({
  id: z.uuid(),
});

export const automationErrorsSchema = z.strictObject({
  name: z.enum(["blank", "too-long"]).nullable(),
  repo: z.enum(["missing"]).nullable(),
  flow: z.enum(["missing", "broken", "on-checkout"]).nullable(),
  flowProblem: z.string().nullable(),
  launchText: z.enum(["missing", "too-long"]).nullable(),
  inputs: z.array(automationInputFaultSchema),
  secrets: z.enum(["not-kept"]).nullable(),
  tool: z.enum(["not-personal"]).nullable(),
  cron: scheduleProblemSchema.nullable(),
});

export const automationSavedSchema = z.strictObject({
  automation: automationDetailSchema.nullable(),
  errors: automationErrorsSchema.nullable(),
});

export const foundAutomationSchema = z.strictObject({
  automation: automationDetailSchema.nullable(),
});

export const foundOccurrenceSchema = z.strictObject({
  occurrence: occurrenceSchema.nullable(),
});

export const turnAutomationInputSchema = z.strictObject({
  id: z.uuid(),
  enabled: z.boolean(),
});

export const answerBurstInputSchema = automationInputSchema.extend({
  burstAt: z.iso.datetime(),
  start: z.discriminatedUnion("kind", [
    z.strictObject({ kind: z.enum(["all", "none"]) }),
    z.strictObject({
      kind: z.literal("chosen"),
      eventIds: z.array(z.uuid()).min(1).max(100),
    }),
  ]),
});

export const burstAnsweredSchema = foundAutomationSchema.extend({
  outcome: z.enum(["answered", "gone"]),
  queued: z.number().int(),
});

export const automationRemovedSchema = z.strictObject({ id: z.uuid() });

export const occurrenceCursorSchema = z.strictObject({
  namedAt: z.iso.datetime(),
  id: z.uuid(),
});

export const listOccurrencesInputSchema = z.strictObject({
  automationId: z.uuid(),
  after: occurrenceCursorSchema.nullable(),
  limit: z.number().int().min(1).max(50),
});

export const occurrencePageSchema = z.strictObject({
  occurrences: z.array(occurrenceSchema),
  total: z.number().int(),
  next: occurrenceCursorSchema.nullable(),
});

export const occurrenceInputSchema = z.strictObject({ id: z.uuid() });

export const approveOccurrenceInputSchema = z.strictObject({
  id: z.uuid(),
  shown: z.array(
    z.strictObject({
      root: z.string(),
      script: z.string(),
      fingerprint: z.string(),
    }),
  ),
  shownTools: z.array(shownToolSchema),
  shownFlowTrusts: shownFlowTrustsSchema.unwrap(),
});

export const runsOfTasksInputSchema = z.strictObject({
  taskIds: z.array(z.uuid()).max(500),
});

export const runsOfTasksSchema = z.strictObject({
  runs: z.array(
    z.strictObject({
      taskId: z.uuid(),
      occurrenceId: z.uuid(),
      automationId: z.uuid(),
      automationName: z.string(),
      namedAt: z.string(),
      automationRemoved: z.boolean(),
    }),
  ),
});

export const previewScheduleInputSchema = z.strictObject({
  cron: z.string().max(200),
});

export const schedulePreviewSchema = z.strictObject({
  problem: scheduleProblemSchema.nullable(),
  next: z.array(z.string()),
});

export const flowAsksInputSchema = z.strictObject({
  repoId: z.uuid(),
  level: offeredFlowLevelSchema,
  name: z.string().min(1),
});

export const flowAsksSchema = z.strictObject({
  step: z.number().int().nullable(),
});

export const archivedAutomationsInputSchema = z.strictObject({
  search: z.string().max(200),
});

export const archivedAutomationSchema = z.strictObject({
  automationId: z.uuid(),
  name: z.string(),
  flowName: z.string(),
  repoName: z.string(),
  removed: z.boolean(),
  runs: z.number().int(),
  runsFound: z.number().int(),
  lastRunAt: z.string(),
});

export const archivedAutomationsSchema = z.strictObject({
  search: z.string(),
  automations: z.array(archivedAutomationSchema),
});

export const archivedRunsInputSchema = z.strictObject({
  automationId: z.uuid(),
  search: z.string().max(200),
  skip: z.number().int().min(0),
  limit: z.number().int().min(1).max(50),
});

export const archivedRunSchema = z.strictObject({
  occurrence: occurrenceSchema,
  documentCount: z.number().int().nullable(),
});

export const archivedRunPageSchema = z.strictObject({
  runs: z.array(archivedRunSchema),
});

export const shownTaskSchema = z.strictObject({ taskId: z.uuid() });

export const automationChangeSchema = z.strictObject({
  automationId: z.uuid(),
  archivedTaskIds: z.array(z.uuid()),
});

export const automationContract = {
  list: oc.input(automationListInputSchema).output(automationListSchema),
  get: oc.input(automationInputSchema).output(foundAutomationSchema),
  create: oc.input(createAutomationInputSchema).output(automationSavedSchema),
  update: oc.input(updateAutomationInputSchema).output(automationSavedSchema),
  turn: oc.input(turnAutomationInputSchema).output(foundAutomationSchema),
  remove: oc.input(automationInputSchema).output(automationRemovedSchema),
  runNow: oc.input(automationInputSchema).output(foundOccurrenceSchema),
  occurrences: oc
    .input(listOccurrencesInputSchema)
    .output(occurrencePageSchema),
  occurrence: oc.input(occurrenceInputSchema).output(occurrenceDetailSchema),
  approve: oc.input(approveOccurrenceInputSchema).output(foundOccurrenceSchema),
  skip: oc.input(occurrenceInputSchema).output(foundOccurrenceSchema),
  look: oc.input(automationInputSchema).output(foundAutomationSchema),
  resume: oc.input(automationInputSchema).output(foundAutomationSchema),
  answerBurst: oc.input(answerBurstInputSchema).output(burstAnsweredSchema),
  trustTool: oc.input(trustToolInputSchema).output(toolTrustedSchema),
  runsOfTasks: oc.input(runsOfTasksInputSchema).output(runsOfTasksSchema),
  preview: oc.input(previewScheduleInputSchema).output(schedulePreviewSchema),
  flowAsks: oc.input(flowAsksInputSchema).output(flowAsksSchema),
  archived: oc
    .input(archivedAutomationsInputSchema)
    .output(archivedAutomationsSchema),
  archivedRuns: oc.input(archivedRunsInputSchema).output(archivedRunPageSchema),
  watchShownTask: oc
    .input(shownTaskSchema)
    .output(eventIterator(shownTaskSchema)),
  watchChanges: oc.output(eventIterator(automationChangeSchema)),
};

export type ScheduleProblem = z.infer<typeof scheduleProblemSchema>;
export type AutomationPause = z.infer<typeof automationPauseSchema>;
export type OccurrenceHold = z.infer<typeof occurrenceHoldSchema>;
export type Occurrence = z.infer<typeof occurrenceSchema>;
export type OccurrenceDetail = z.infer<typeof occurrenceDetailSchema>;
export type TriggerEvent = z.infer<typeof triggerEventSchema>;
export type TriggerFailure = z.infer<typeof triggerFailureSchema>;
export type TriggerStop = z.infer<typeof triggerStopSchema>;
export type TriggerReading = z.infer<typeof triggerReadingSchema>;
export type AutomationTrigger = z.infer<typeof automationTriggerSchema>;
export type AutomationStart = z.infer<typeof automationStartSchema>;
export type Automation = z.infer<typeof automationSchema>;
export type AutomationAgent = z.infer<typeof automationAgentSchema>;

export type AutomationDetail = z.infer<typeof automationDetailSchema>;
export type FoundAutomation = z.infer<typeof foundAutomationSchema>;
export type FoundOccurrence = z.infer<typeof foundOccurrenceSchema>;
export type AutomationListInput = z.infer<typeof automationListInputSchema>;
export type AutomationList = z.infer<typeof automationListSchema>;
export type AutomationInput = z.infer<typeof automationInputSchema>;
export type CreateAutomationInput = z.infer<typeof createAutomationInputSchema>;
export type UpdateAutomationInput = z.infer<typeof updateAutomationInputSchema>;
export type AutomationErrors = z.infer<typeof automationErrorsSchema>;
export type AutomationSaved = z.infer<typeof automationSavedSchema>;
export type TurnAutomationInput = z.infer<typeof turnAutomationInputSchema>;
export type AutomationRemoved = z.infer<typeof automationRemovedSchema>;
export type ListOccurrencesInput = z.infer<typeof listOccurrencesInputSchema>;
export type OccurrencePage = z.infer<typeof occurrencePageSchema>;
export type OccurrenceInput = z.infer<typeof occurrenceInputSchema>;
export type ApproveOccurrenceInput = z.infer<
  typeof approveOccurrenceInputSchema
>;
export type AnswerBurstInput = z.infer<typeof answerBurstInputSchema>;
export type BurstAnswered = z.infer<typeof burstAnsweredSchema>;
export type RunsOfTasksInput = z.infer<typeof runsOfTasksInputSchema>;
export type RunsOfTasks = z.infer<typeof runsOfTasksSchema>;
export type PreviewScheduleInput = z.infer<typeof previewScheduleInputSchema>;
export type SchedulePreview = z.infer<typeof schedulePreviewSchema>;
export type FlowAsksInput = z.infer<typeof flowAsksInputSchema>;
export type FlowAsks = z.infer<typeof flowAsksSchema>;
export type ArchivedAutomationsInput = z.infer<
  typeof archivedAutomationsInputSchema
>;
export type ArchivedAutomation = z.infer<typeof archivedAutomationSchema>;
export type ArchivedAutomations = z.infer<typeof archivedAutomationsSchema>;
export type ArchivedRunsInput = z.infer<typeof archivedRunsInputSchema>;
export type ArchivedRun = z.infer<typeof archivedRunSchema>;
export type ArchivedRunPage = z.infer<typeof archivedRunPageSchema>;
export type AutomationChange = z.infer<typeof automationChangeSchema>;
