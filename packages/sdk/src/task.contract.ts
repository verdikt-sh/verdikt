import { eventIterator, oc } from "@orpc/contract";
import { z } from "zod";

import {
  filledInputsSchema,
  flowNameSchema,
  launchFromSchema,
  newFlowLevelSchema,
  withoutToolsSchema,
  askToolsOfSchema,
  newToolNameSchema,
  toolNameSchema,
} from "./flow-local.js";
import { stepTargetSchema } from "./flow-run-step.js";
import { labelSchema } from "./label.contract.js";
import { agentIdSchema } from "./preference.contract.js";
import { startRefSchema } from "./repo.contract.js";
import {
  sessionChoicesSchema,
  sessionPromptSchema,
  sessionSchema,
} from "./session.contract.js";
import { PROMPT_MAX_LENGTH } from "./task-title.js";

export const worktreeStatusSchema = z.enum(["creating", "ready", "failed"]);

export const worktreeFailureSchema = z.enum([
  "repo-missing",
  "base-missing",
  "branch-unavailable",
  "path-taken",
  "timed-out",
  "git-missing",
  "git-too-old",
  "interrupted",
  "never-made",
  "unknown",
]);

export const worktreeSchema = z.strictObject({
  kind: z.enum(["worktree", "checkout"]),
  status: worktreeStatusSchema,
  path: z.string().nullable(),
  failure: worktreeFailureSchema.nullable(),
});

export const taskStateSchema = z.enum(["on", "off"]);

export const taskRunningSchema = z.enum(["running", "ready", "stopped"]);

export const taskRunningChangesSchema = z.strictObject({
  changes: z.array(
    z.strictObject({ taskId: z.uuid(), running: taskRunningSchema }),
  ),
});

export const taskSchema = z.strictObject({
  id: z.uuid(),
  title: z.string(),
  orgId: z.uuid().nullable(),
  pinned: z.boolean(),
  pickedUp: z
    .strictObject({
      memberName: z.string(),
      memberTaskState: z.enum(["on", "off", "archived", "gone"]),
    })
    .nullable(),
  sessions: z.array(sessionSchema),
  repoName: z.string(),
  branch: z.string().nullable(),
  worktree: worktreeSchema,
  state: taskStateSchema,
});

export const flowConversationSchema = z.strictObject({
  task: taskSchema,
  sessionId: z.uuid(),
  flowId: z.string(),
  flowName: z.string(),
  level: newFlowLevelSchema,
  path: z.string(),
  request: z.string(),
  purpose: z.enum(["new", "change"]),
  written: z.boolean(),
  startedAt: z.iso.datetime(),
});

export const toolConversationSchema = z.strictObject({
  task: taskSchema,
  sessionId: z.uuid(),
  repoId: z.uuid().nullable(),
  toolName: z.string(),
  level: newFlowLevelSchema,
  path: z.string(),
  request: z.string(),
  purpose: z.enum(["new", "change"]),
  startedAt: z.iso.datetime(),
});

export const taskListSchema = z.strictObject({
  tasks: z.array(taskSchema),
  flowConversations: z.array(flowConversationSchema),
  toolConversations: z.array(toolConversationSchema),
});

export const archivedTaskSchema = z.strictObject({
  id: z.uuid(),
  title: z.string(),
  flowName: z.string().nullable(),
  repoName: z.string(),
  sessionCount: z.number().int().nonnegative(),
  documentCount: z.number().int().nonnegative().nullable(),
  onCheckout: z.boolean(),
  archivedAt: z.iso.datetime(),
});

export const archivedSessionSchema = z.strictObject({
  id: z.uuid(),
  title: z.string(),
  taskId: z.uuid(),
  taskTitle: z.string(),
  repoName: z.string(),
  archivedAt: z.iso.datetime(),
});

export const archivedFlowConversationSchema = z.strictObject({
  id: z.uuid(),
  flowId: z.string(),
  flowName: z.string(),
  request: z.string(),
  place: z.string(),
  archivedAt: z.iso.datetime(),
});

export const archivedToolConversationSchema = z.strictObject({
  id: z.uuid(),
  repoId: z.uuid().nullable(),
  toolName: z.string(),
  request: z.string(),
  place: z.string(),
  archivedAt: z.iso.datetime(),
});

export const archivedListSchema = z.strictObject({
  tasks: z.array(archivedTaskSchema),
  flowConversations: z.array(archivedFlowConversationSchema),
  toolConversations: z.array(archivedToolConversationSchema),
  sessions: z.array(archivedSessionSchema),
});

export const archivedListInputSchema = z.object({
  orgId: z.uuid().nullable(),
});

export const archivedInEverySpaceSchema = z.strictObject({
  tasks: z.array(archivedTaskSchema.extend({ orgId: z.uuid().nullable() })),
  flowConversations: z.array(
    archivedFlowConversationSchema.extend({ orgId: z.uuid().nullable() }),
  ),
  toolConversations: z.array(
    archivedToolConversationSchema.extend({ orgId: z.uuid().nullable() }),
  ),
  sessions: z.array(
    archivedSessionSchema.extend({ orgId: z.uuid().nullable() }),
  ),
});

export const moveTaskInputSchema = z.object({
  taskId: z.uuid(),
  beforeTaskId: z.uuid().nullable(),
});

export const createdTaskSchema = taskSchema.extend({
  flowStep: stepTargetSchema.nullable(),
});

export const createTaskInputSchema = z.object({
  orgId: z.uuid().nullable(),
  id: z.uuidv7(),
  prompt: sessionPromptSchema,
  inputs: filledInputsSchema,
  from: launchFromSchema,
  repoId: z.uuid(),
  startRef: startRefSchema,
  withoutTools: withoutToolsSchema,
  askToolsOf: askToolsOfSchema,
  session: sessionChoicesSchema.extend({ id: z.uuidv7() }),
  stepsAgent: agentIdSchema.nullish(),
  labels: z.array(labelSchema).default([]),
});

export const changeFlowInputSchema = z.object({
  id: z.uuidv7(),
  flowId: z.string().min(1),
  request: z.string().trim().min(1).max(PROMPT_MAX_LENGTH),
  session: sessionChoicesSchema.extend({ id: z.uuidv7() }),
});

export const newFlowInputSchema = z.object({
  id: z.uuidv7(),
  repoId: z.uuid().nullable(),
  level: newFlowLevelSchema,
  name: flowNameSchema,
  from: z.string().min(1).nullable(),
  request: z.string().trim().min(1).max(PROMPT_MAX_LENGTH),
  session: sessionChoicesSchema.extend({ id: z.uuidv7() }),
});

export const writeToolInputSchema = z
  .object({
    id: z.uuidv7(),
    repoId: z.uuid().nullable(),
    request: z.string().trim().min(1).max(PROMPT_MAX_LENGTH),
    session: sessionChoicesSchema.extend({ id: z.uuidv7() }),
  })
  .and(
    z.discriminatedUnion("purpose", [
      z.object({ purpose: z.literal("new"), name: newToolNameSchema }),
      z.object({ purpose: z.literal("change"), name: toolNameSchema }),
    ]),
  );

export const flowConversationTaskSchema = createdTaskSchema.extend({
  flowId: z.string(),
});

export const renameTaskInputSchema = z.object({
  taskId: z.uuid(),
  title: z.string().trim().min(1),
});

export const turnTaskInputSchema = z.object({
  taskId: z.uuid(),
  state: taskStateSchema,
});

export const pinTaskInputSchema = z.object({
  taskId: z.uuid(),
});

export const moveTaskToOrganisationInputSchema = z.object({
  taskId: z.uuid(),
  orgId: z.uuid(),
});

export const moveTaskToPersonalInputSchema = z.object({
  taskId: z.uuid(),
});

export const moveToPersonalFactsSchema = z.strictObject({
  membersCommented: z.boolean(),
});

export const unpinTaskInputSchema = z.object({
  taskId: z.uuid(),
});

export const archiveTaskInputSchema = z.object({
  taskId: z.uuid(),
});

export const archiveOutcomeSchema = z.strictObject({
  outcome: z.enum(["done", "failed"]),
});

export const uncommittedFileSchema = z.strictObject({
  path: z.string(),
  status: z.enum(["modified", "untracked", "added", "deleted"]),
  added: z.number().int().nonnegative().nullable(),
  removed: z.number().int().nonnegative().nullable(),
});

export const uncommittedSchema = z.discriminatedUnion("kind", [
  z.strictObject({
    kind: z.literal("listed"),
    files: z.array(uncommittedFileSchema),
    total: z.number().int().nonnegative(),
  }),
  z.strictObject({ kind: z.literal("unknown") }),
  z.strictObject({ kind: z.literal("none") }),
]);

export const taskUncommittedSchema = z.strictObject({
  uncommitted: uncommittedSchema,
  teardown: z.boolean(),
});

export const taskDoneSchema = z.null();

export const restoreTaskInputSchema = z.object({
  taskId: z.uuid(),
});

export const watchRestoreInputSchema = z.object({
  taskId: z.uuid(),
  after: z.number().int().min(0),
});

export const restoreStepSchema = z.enum([
  "worktree",
  "documents",
  "launch",
  "resume",
]);

export const restoreFailureCauseSchema = z.enum([
  "path-occupied",
  "branch-elsewhere",
  "branch-missing",
  "branch-unavailable",
  "locked-by-other",
  "repo-missing",
  "base-missing",
  "git-missing",
  "git-too-old",
  "timed-out",
  "uncommitted-not-put-back",
  "flow-not-back",
  "interrupted",
  "unknown",
]);

export const restoreRunSchema = z.strictObject({
  kind: z.enum(["task", "worktree", "new-worktree"]),
  step: restoreStepSchema,
  failure: z
    .strictObject({
      cause: restoreFailureCauseSchema,
      detail: z.string().nullable(),
    })
    .nullable(),
  sessionId: z.uuid().nullable(),
  worktree: z.strictObject({
    path: z.string(),
    shown: z.string(),
    branch: z.string(),
    base: z.string().nullable(),
  }),
  documents: z.strictObject({
    count: z.number().int().nonnegative().nullable(),
    folder: z.string(),
  }),
  port: z.number().int().nullable(),
});

export const restoredTaskSchema = z.strictObject({
  task: taskSchema,
  sessionId: z.uuid().nullable(),
});

export const restoreRunSnapshotSchema = z.strictObject({
  run: restoreRunSchema.nullable(),
  next: z.number().int(),
});

export const restoreOutcomeSchema = z.strictObject({
  outcome: z.enum(["done", "failed", "none"]),
  path: z.string().nullable(),
  shown: z.string().nullable(),
  step: restoreStepSchema.nullable(),
  conflict: z
    .strictObject({ paths: z.array(z.string()), commit: z.string() })
    .nullable(),
});

export const restoreWorktreeInputSchema = z.object({
  taskId: z.uuid(),
  branch: z.enum(["kept", "new-from-base"]),
});

export const worktreePresenceSchema = z.strictObject({
  kind: z.enum(["present", "missing"]),
  shown: z.string().nullable(),
  branch: z
    .strictObject({
      name: z.string(),
      state: z.enum(["kept", "gone", "unknown"]),
      base: z.string().nullable(),
    })
    .nullable(),
});

export const retryWorktreeInputSchema = z.object({
  taskId: z.uuid(),
});

export const taskContract = {
  list: oc.output(taskListSchema),
  archived: oc.input(archivedListInputSchema).output(archivedListSchema),
  archivedInEverySpace: oc.output(archivedInEverySpaceSchema),
  move: oc.input(moveTaskInputSchema).output(taskDoneSchema),
  create: oc.input(createTaskInputSchema).output(createdTaskSchema),
  changeFlow: oc
    .input(changeFlowInputSchema)
    .output(flowConversationTaskSchema),
  newFlow: oc.input(newFlowInputSchema).output(flowConversationTaskSchema),
  writeTool: oc.input(writeToolInputSchema).output(createdTaskSchema),
  rename: oc.input(renameTaskInputSchema).output(taskDoneSchema),
  turn: oc.input(turnTaskInputSchema).output(taskDoneSchema),
  pin: oc.input(pinTaskInputSchema).output(taskDoneSchema),
  unpin: oc.input(unpinTaskInputSchema).output(taskDoneSchema),
  moveToOrganisation: oc
    .input(moveTaskToOrganisationInputSchema)
    .output(taskDoneSchema),
  moveToPersonal: oc
    .input(moveTaskToPersonalInputSchema)
    .output(taskDoneSchema),
  moveToPersonalFacts: oc
    .input(moveTaskToPersonalInputSchema)
    .output(moveToPersonalFactsSchema),
  archive: oc.input(archiveTaskInputSchema).output(taskDoneSchema),
  archiveSettled: oc.input(archiveTaskInputSchema).output(archiveOutcomeSchema),
  uncommitted: oc.input(archiveTaskInputSchema).output(taskUncommittedSchema),
  restore: oc.input(restoreTaskInputSchema).output(restoredTaskSchema),
  restoreRun: oc.input(restoreTaskInputSchema).output(restoreRunSnapshotSchema),
  watchRestore: oc
    .input(watchRestoreInputSchema)
    .output(eventIterator(restoreRunSnapshotSchema)),
  restoreSettled: oc.input(restoreTaskInputSchema).output(restoreOutcomeSchema),
  worktreePresence: oc
    .input(restoreTaskInputSchema)
    .output(worktreePresenceSchema),
  restoreWorktree: oc
    .input(restoreWorktreeInputSchema)
    .output(restoredTaskSchema),
  retryWorktree: oc.input(retryWorktreeInputSchema).output(taskDoneSchema),
  watchRunning: oc.output(eventIterator(taskRunningChangesSchema)),
};

export type Task = z.infer<typeof taskSchema>;
export type TaskList = z.infer<typeof taskListSchema>;
export type ArchivedTask = z.infer<typeof archivedTaskSchema>;
export type ArchivedSession = z.infer<typeof archivedSessionSchema>;
export type ArchivedList = z.infer<typeof archivedListSchema>;
export type ArchivedListInput = z.infer<typeof archivedListInputSchema>;
export type ArchivedInEverySpace = z.infer<typeof archivedInEverySpaceSchema>;
export type WorktreeStatus = z.infer<typeof worktreeStatusSchema>;
export type WorktreeFailure = z.infer<typeof worktreeFailureSchema>;
export type Worktree = z.infer<typeof worktreeSchema>;
export type MoveTaskInput = z.infer<typeof moveTaskInputSchema>;
export type CreateTaskInput = z.infer<typeof createTaskInputSchema>;
export type ChangeFlowInput = z.infer<typeof changeFlowInputSchema>;
export type NewFlowInput = z.infer<typeof newFlowInputSchema>;
export type WriteToolInput = z.infer<typeof writeToolInputSchema>;
export type ToolConversation = z.infer<typeof toolConversationSchema>;
export type ArchivedToolConversation = z.infer<
  typeof archivedToolConversationSchema
>;
export type FlowConversation = z.infer<typeof flowConversationSchema>;
export type FlowConversationTask = z.infer<typeof flowConversationTaskSchema>;
export type ArchivedFlowConversation = z.infer<
  typeof archivedFlowConversationSchema
>;
export type CreatedTask = z.infer<typeof createdTaskSchema>;
export type TaskDone = z.infer<typeof taskDoneSchema>;
export type RenameTaskInput = z.infer<typeof renameTaskInputSchema>;
export type TaskState = z.infer<typeof taskStateSchema>;
export type TaskRunning = z.infer<typeof taskRunningSchema>;
export type TaskRunningChanges = z.infer<typeof taskRunningChangesSchema>;
export type TurnTaskInput = z.infer<typeof turnTaskInputSchema>;
export type PinTaskInput = z.infer<typeof pinTaskInputSchema>;
export type MoveTaskToOrganisationInput = z.infer<
  typeof moveTaskToOrganisationInputSchema
>;
export type MoveTaskToPersonalInput = z.infer<
  typeof moveTaskToPersonalInputSchema
>;
export type MoveToPersonalFacts = z.infer<typeof moveToPersonalFactsSchema>;
export type UnpinTaskInput = z.infer<typeof unpinTaskInputSchema>;
export type ArchiveTaskInput = z.infer<typeof archiveTaskInputSchema>;
export type ArchiveOutcome = z.infer<typeof archiveOutcomeSchema>;
export type UncommittedFile = z.infer<typeof uncommittedFileSchema>;
export type Uncommitted = z.infer<typeof uncommittedSchema>;
export type TaskUncommitted = z.infer<typeof taskUncommittedSchema>;
export type RestoreTaskInput = z.infer<typeof restoreTaskInputSchema>;
export type WatchRestoreInput = z.infer<typeof watchRestoreInputSchema>;
export type RestoreStep = z.infer<typeof restoreStepSchema>;
export type RestoreFailureCause = z.infer<typeof restoreFailureCauseSchema>;
export type RestoreRun = z.infer<typeof restoreRunSchema>;
export type RestoredTask = z.infer<typeof restoredTaskSchema>;
export type RestoreRunSnapshot = z.infer<typeof restoreRunSnapshotSchema>;
export type RestoreWorktreeInput = z.infer<typeof restoreWorktreeInputSchema>;
export type RetryWorktreeInput = z.infer<typeof retryWorktreeInputSchema>;
export type WorktreePresence = z.infer<typeof worktreePresenceSchema>;
export type RestoreOutcome = z.infer<typeof restoreOutcomeSchema>;
