import { z } from "zod";

import { serverProcedure } from "./access.js";
import { DOCUMENT_PATH_MAX } from "./document-path.js";
import {
  contentHashSchema,
  documentKindNamesSchema,
} from "./documents.contract.js";
import { syncErrors } from "./errors.js";
import { syncedIdSchema } from "./ids.js";

export const SYNC_PUSH_MAX_MUTATIONS = 100;

export const SYNC_MUTATION_NAMES = {
  TASK_SAVE: "task.save",
  COMMENT_THREAD_SAVE: "commentThread.save",
  COMMENT_THREAD_RESOLVE: "commentThread.resolve",
  COMMENT_SAVE: "comment.save",
  DOCUMENT_SAVE: "document.save",
  TASK_ACTIVITY_SAVE: "taskActivity.save",
  AUTOMATION_SAVE: "automation.save",
  TASK_LABEL: "task.label",
  LABEL_NAME_SAVE: "labelName.save",
} as const;

export type SyncMutationName =
  (typeof SYNC_MUTATION_NAMES)[keyof typeof SYNC_MUTATION_NAMES];

export const SYNC_TASK_TITLE_MAX = 120;

export const SYNC_NAME_MAX = 255;

export const SYNC_PATH_MAX = DOCUMENT_PATH_MAX;

export const SYNC_ANCHOR_EXACT_MAX = 1_048_576;

export const SYNC_ANCHOR_CONTEXT_MAX = 32;

export const SYNC_COMMENT_BODY_MAX = 10_000;

const memberIdSchema = z.string().min(1).max(64);

const instantSchema = z.iso.datetime();

const visibilitySchema = z.enum(["private", "organization"]).catch("private");

const ownerRowSchema = {
  id: syncedIdSchema,
  createdAt: instantSchema,
  updatedAt: instantSchema,
  deletedAt: instantSchema.nullable(),
};

const syncedRowSchema = {
  ...ownerRowSchema,
  visibility: visibilitySchema,
};

export const taskSaveArgsSchema = z.object({
  ...syncedRowSchema,
  title: z.string().min(1).max(SYNC_TASK_TITLE_MAX),
  repoName: z.string().min(1).max(SYNC_NAME_MAX),
  repoRemote: z.string().min(1).max(SYNC_NAME_MAX).nullable().optional(),
  branch: z.string().min(1).max(SYNC_NAME_MAX).nullable(),
  position: z.number(),
  // oxlint-disable-next-line verdikt-server-contract/enum-tolerates-new-values -- a fallback would overwrite the task with a state its author never chose; the server refuses this one mutation instead (`TaskSaveReader`), and the app logs the refusal
  state: z.enum(["on", "off", "archived"]),
  pinned: z.boolean(),
  archivedAt: instantSchema.nullable(),
  archivedDocuments: z.number().int().min(0).nullable(),
});

export const commentAnchorSchema = z.object({
  unit: z
    .enum(["block", "list-item", "table-cell", "code", "change"])
    .catch("block"),
  exact: z.string().min(1).max(SYNC_ANCHOR_EXACT_MAX),
  prefix: z.string().max(SYNC_ANCHOR_CONTEXT_MAX).nullable(),
  suffix: z.string().max(SYNC_ANCHOR_CONTEXT_MAX).nullable(),
});

export const commentThreadSaveArgsSchema = z.object({
  ...syncedRowSchema,
  taskId: syncedIdSchema,
  path: z.string().min(1).max(SYNC_PATH_MAX),
  anchor: commentAnchorSchema,
  resolvedAt: instantSchema.nullable(),
  resolvedBy: memberIdSchema.nullable(),
});

export const commentThreadResolveArgsSchema = z.object({
  id: syncedIdSchema,
  resolvedAt: instantSchema.nullable(),
  updatedAt: instantSchema,
});

export const commentSaveArgsSchema = z.object({
  ...syncedRowSchema,
  threadId: syncedIdSchema,
  body: z.string().max(SYNC_COMMENT_BODY_MAX),
  editedAt: instantSchema.nullable(),
  writtenWith: z.string().max(SYNC_NAME_MAX).nullable().optional(),
});

export const documentSaveArgsSchema = z.object({
  ...syncedRowSchema,
  taskId: syncedIdSchema,
  path: z.string().min(1).max(SYNC_PATH_MAX),
  contentHash: contentHashSchema,
  size: z.number().int().min(0),
});

export const SYNC_ACTIVITY_COUNT_MAX = 10_000;

export const SYNC_FLOW_STEPS_MAX = 1000;

const activityCountSchema = z
  .number()
  .int()
  .min(0)
  .max(SYNC_ACTIVITY_COUNT_MAX);

export const SYNC_RUN_STATUS_MAX = 32;

export const activityRunStatusSchema = z
  .string()
  .min(1)
  .max(SYNC_RUN_STATUS_MAX);

export const taskActivitySaveArgsSchema = z.object({
  ...syncedRowSchema,
  flowName: z.string().min(1).max(SYNC_NAME_MAX).nullable(),
  personal: z.boolean(),
  runStatus: activityRunStatusSchema.nullable(),
  stepName: z.string().min(1).max(SYNC_NAME_MAX).nullable(),
  stepRound: z.number().int().min(0).max(SYNC_FLOW_STEPS_MAX),
  stepIndex: z.number().int().min(0).max(SYNC_FLOW_STEPS_MAX),
  stepCount: z.number().int().min(0).max(SYNC_FLOW_STEPS_MAX),
  sessions: activityCountSchema,
  working: activityCountSchema,
  needsInput: activityCountSchema,
  failed: activityCountSchema,
});

export const SYNC_FLOW_LEVEL_MAX = 32;

export const SYNC_AGENT_MAX = 64;

export const SYNC_TAKE_OVERS_MAX = 1_000_000;

export const SYNC_LAUNCH_TEXT_MAX = 100_000;

export const SYNC_AUTOMATION_INPUT_MAX = 100_000;

export const SYNC_TRIGGER_KIND_MAX = 32;

export const SYNC_TRIGGER_MAX = 100_000;

const automationInputNameSchema = z.string().min(1).max(SYNC_NAME_MAX);

const automationAgentSchema = z.object({
  id: z.string().min(1).max(SYNC_AGENT_MAX),
  model: z.string().min(1).max(SYNC_NAME_MAX),
  effort: z.string().min(1).max(SYNC_AGENT_MAX),
  permissionMode: z.string().min(1).max(SYNC_AGENT_MAX),
  fastMode: z.boolean(),
});

const automationTriggerSchema = z.looseObject({
  kind: z.string().min(1).max(SYNC_TRIGGER_KIND_MAX),
});

export const automationSaveArgsSchema = z.object({
  ...ownerRowSchema,
  name: z.string().min(1).max(SYNC_NAME_MAX),
  flowLevel: z.string().min(1).max(SYNC_FLOW_LEVEL_MAX),
  flowName: z.string().min(1).max(SYNC_NAME_MAX),
  repoName: z.string().min(1).max(SYNC_NAME_MAX),
  repoRemote: z.string().min(1).max(SYNC_NAME_MAX).nullable(),
  launchText: z.string().max(SYNC_LAUNCH_TEXT_MAX).nullable(),
  inputs: z.record(
    automationInputNameSchema,
    z.string().max(SYNC_AUTOMATION_INPUT_MAX),
  ),
  secretInputs: z.array(automationInputNameSchema),
  agent: automationAgentSchema.nullable().optional(),
  cron: z.string().min(1).max(SYNC_NAME_MAX),
  trigger: automationTriggerSchema.nullable().optional(),
  enabled: z.boolean(),
  deviceId: z.string().min(1).max(SYNC_NAME_MAX),
  takeOvers: z.number().int().min(0).max(SYNC_TAKE_OVERS_MAX),
});

export const SYNC_LABEL_KEY_MAX = 64;

export const SYNC_LABEL_VALUE_MAX = 256;

export const SYNC_LABEL_ORIGIN_MAX = 32;

const labelKeySchema = z.string().min(1).max(SYNC_LABEL_KEY_MAX);

const labelValueSchema = z.string().min(1).max(SYNC_LABEL_VALUE_MAX).nullable();

const pushedLabelSchema = z.object({
  key: labelKeySchema,
  value: labelValueSchema,
  originKind: z.string().min(1).max(SYNC_LABEL_ORIGIN_MAX),
  originName: z.string().min(1).max(SYNC_NAME_MAX).nullable(),
  setAt: instantSchema,
});

export const taskLabelArgsSchema = z.object({
  id: syncedIdSchema,
  updatedAt: instantSchema,
  set: z.array(pushedLabelSchema),
  remove: z.array(labelKeySchema),
});

const remoteLabelSchema = pushedLabelSchema.extend({ setBy: memberIdSchema });

export const labelNameSaveArgsSchema = z.object({
  ...syncedRowSchema,
  key: labelKeySchema,
  value: labelValueSchema,
  toKey: labelKeySchema.nullable(),
  toValue: labelValueSchema,
  hiddenBefore: instantSchema.nullable(),
});

export const syncMutationArgs = {
  [SYNC_MUTATION_NAMES.TASK_SAVE]: taskSaveArgsSchema,
  [SYNC_MUTATION_NAMES.COMMENT_THREAD_SAVE]: commentThreadSaveArgsSchema,
  [SYNC_MUTATION_NAMES.COMMENT_THREAD_RESOLVE]: commentThreadResolveArgsSchema,
  [SYNC_MUTATION_NAMES.COMMENT_SAVE]: commentSaveArgsSchema,
  [SYNC_MUTATION_NAMES.DOCUMENT_SAVE]: documentSaveArgsSchema,
  [SYNC_MUTATION_NAMES.TASK_ACTIVITY_SAVE]: taskActivitySaveArgsSchema,
  [SYNC_MUTATION_NAMES.AUTOMATION_SAVE]: automationSaveArgsSchema,
  [SYNC_MUTATION_NAMES.TASK_LABEL]: taskLabelArgsSchema,
  [SYNC_MUTATION_NAMES.LABEL_NAME_SAVE]: labelNameSaveArgsSchema,
} as const;

export const pushedMutationSchema = z.object({
  id: z.number().int().min(1),
  name: z.string().min(1).max(64),
  args: z.record(z.string(), z.unknown()),
});

export const pushInputSchema = z.object({
  clientId: z.uuid(),
  mutations: z.array(pushedMutationSchema).min(1).max(SYNC_PUSH_MAX_MUTATIONS),
});

export const pushResultSchema = z.object({
  id: z.number().int(),
  status: z.enum(["applied", "already-applied", "refused"]).catch("refused"),
  code: z.string().nullable(),
});

export const pushOutputSchema = z.object({
  results: z.array(pushResultSchema),
  lastMutationId: z.number().int(),
  reached: z.number().int(),
});

export const SYNC_PULL_MAX_CHANGES = 1000;

export const SYNC_PULL_DEFAULT_CHANGES = 500;

export const SYNCED_TABLE_NAMES = [
  "task",
  "comment_thread",
  "comment",
  "document",
  "task_activity",
  "automation_copy",
  "label_name",
] as const;

export type SyncedTableName = (typeof SYNCED_TABLE_NAMES)[number];

export const syncEpochSchema = z.object({
  id: z.uuid(),
  seq: z.number().int().min(0),
});

export const syncSeenSchema = z.object({
  clientId: z.uuid(),
  epoch: syncEpochSchema.nullable(),
});

export const syncHistorySchema = z.object({
  epoch: syncEpochSchema,
  follows: z.boolean(),
  lastMutationId: z.number().int().min(0),
});

export const pullInputSchema = z.object({
  after: z.number().int().min(0),
  limit: z
    .number()
    .int()
    .min(1)
    .max(SYNC_PULL_MAX_CHANGES)
    .default(SYNC_PULL_DEFAULT_CHANGES),
  kinds: documentKindNamesSchema.optional(),
  seen: syncSeenSchema.optional(),
});

export const syncedChangeSchema = z.object({
  seq: z.number().int(),
  table: z.string().min(1).max(64),
  row: z.record(z.string(), z.unknown()),
});

export const pullOutputSchema = z.object({
  changes: z.array(syncedChangeSchema),
  cursor: z.number().int(),
  reached: z.number().int(),
  more: z.boolean(),
  directory: z.number().int().min(0).nullable().default(null),
  storage: z.number().int().min(0).nullable().default(null),
  history: syncHistorySchema.nullable().default(null),
});

export const syncContract = {
  push: serverProcedure
    .meta({ access: "member" })
    .route({ method: "POST", path: "/sync/push" })
    .errors(syncErrors)
    .input(pushInputSchema)
    .output(pushOutputSchema),
  pull: serverProcedure
    .meta({ access: "member" })
    .route({ method: "POST", path: "/sync/pull" })
    .input(pullInputSchema)
    .output(pullOutputSchema),
};

export type TaskSaveArgs = z.infer<typeof taskSaveArgsSchema>;

export type CommentThreadSaveArgs = z.infer<typeof commentThreadSaveArgsSchema>;

export type CommentThreadResolveArgs = z.infer<
  typeof commentThreadResolveArgsSchema
>;

export type CommentSaveArgs = z.infer<typeof commentSaveArgsSchema>;

export type DocumentSaveArgs = z.infer<typeof documentSaveArgsSchema>;

export type TaskActivitySaveArgs = z.infer<typeof taskActivitySaveArgsSchema>;

export type AutomationSaveArgs = z.infer<typeof automationSaveArgsSchema>;

export type TaskLabelArgs = z.infer<typeof taskLabelArgsSchema>;

export type RemoteLabel = z.infer<typeof remoteLabelSchema>;

export type LabelNameSaveArgs = z.infer<typeof labelNameSaveArgsSchema>;

export type PushedMutation = z.infer<typeof pushedMutationSchema>;

export type PushInput = z.infer<typeof pushInputSchema>;

export type PushResult = z.infer<typeof pushResultSchema>;

export type Pushed = z.infer<typeof pushOutputSchema>;

export type SyncEpoch = z.infer<typeof syncEpochSchema>;

export type SyncSeen = z.infer<typeof syncSeenSchema>;

export type SyncHistory = z.infer<typeof syncHistorySchema>;

export type PullInput = z.infer<typeof pullInputSchema>;

export type SyncedChange = z.infer<typeof syncedChangeSchema>;

export type Pulled = z.infer<typeof pullOutputSchema>;
