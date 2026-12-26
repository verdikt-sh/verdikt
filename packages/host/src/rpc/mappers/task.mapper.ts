import { ArchiveTaskCommand } from "@repo/core/modules/archive/commands/archive-task/archive-task.command";
import { RestoreTaskCommand } from "@repo/core/modules/archive/commands/restore-task/restore-task.command";
import type { RestoredTaskResponseDto } from "@repo/core/modules/archive/commands/restore-task/restore-task.response.dto";
import { RestoreWorktreeCommand } from "@repo/core/modules/archive/commands/restore-worktree/restore-worktree.command";
import { AwaitArchiveQuery } from "@repo/core/modules/archive/queries/await-archive/await-archive.query";
import type { AwaitArchiveResponseDto } from "@repo/core/modules/archive/queries/await-archive/await-archive.response.dto";
import { AwaitRestoreQuery } from "@repo/core/modules/archive/queries/await-restore/await-restore.query";
import type { AwaitRestoreResponseDto } from "@repo/core/modules/archive/queries/await-restore/await-restore.response.dto";
import { GetRestoreRunQuery } from "@repo/core/modules/archive/queries/get-restore-run/get-restore-run.query";
import type {
  RestoreRunResponseDto,
  RestoreRunSnapshotResponseDto,
} from "@repo/core/modules/archive/queries/get-restore-run/get-restore-run.response.dto";
import { GetWorktreePresenceQuery } from "@repo/core/modules/archive/queries/get-worktree-presence/get-worktree-presence.query";
import type { WorktreePresenceResponseDto } from "@repo/core/modules/archive/queries/get-worktree-presence/get-worktree-presence.response.dto";
import { ListUncommittedQuery } from "@repo/core/modules/archive/queries/list-uncommitted/list-uncommitted.query";
import type {
  ListedUncommitted,
  ListUncommittedResponseDto,
} from "@repo/core/modules/archive/queries/list-uncommitted/list-uncommitted.response.dto";
import { MoveTaskToOrganisationCommand } from "@repo/core/modules/sync/commands/move-task-to-organisation/move-task-to-organisation.command";
import type { FlowConversationTaskResponseDto } from "@repo/core/modules/task/commands/change-flow/change-flow.response.dto";
import { CreateTaskCommand } from "@repo/core/modules/task/commands/create-task/create-task.command";
import type { CreateTaskResponseDto } from "@repo/core/modules/task/commands/create-task/create-task.response.dto";
import { MoveTaskCommand } from "@repo/core/modules/task/commands/move-task/move-task.command";
import { PinTaskCommand } from "@repo/core/modules/task/commands/pin-task/pin-task.command";
import { RenameTaskCommand } from "@repo/core/modules/task/commands/rename-task/rename-task.command";
import { RetryWorktreeCommand } from "@repo/core/modules/task/commands/retry-worktree/retry-worktree.command";
import { TurnTaskCommand } from "@repo/core/modules/task/commands/turn-task/turn-task.command";
import { UnpinTaskCommand } from "@repo/core/modules/task/commands/unpin-task/unpin-task.command";
import { ListArchivedQuery } from "@repo/core/modules/task/queries/list-archived/list-archived.query";
import type {
  ArchivedFlowConversation as CoreArchivedFlowConversation,
  ArchivedSession as CoreArchivedSession,
  ArchivedTask as CoreArchivedTask,
  ListArchivedResponseDto,
} from "@repo/core/modules/task/queries/list-archived/list-archived.response.dto";
import { ListTasksQuery } from "@repo/core/modules/task/queries/list-tasks/list-tasks.query";
import type {
  FlowConversationResponseDto,
  ListTasksResponseDto,
  ListTasksTaskDto,
} from "@repo/core/modules/task/queries/list-tasks/list-tasks.response.dto";
import {
  toSessionTarget,
  toStepRunTarget,
} from "@repo/host/rpc/mappers/flow.mapper";
import type {
  ArchiveOutcome,
  ArchiveTaskInput,
  ArchivedList,
  ArchivedSession,
  ArchivedTask,
  CreatedTask,
  CreateTaskInput,
  MoveTaskInput,
  MoveTaskToOrganisationInput,
  PinTaskInput,
  RenameTaskInput,
  RestoreOutcome,
  RestoreRun,
  RestoreRunSnapshot,
  RestoreTaskInput,
  RestoreWorktreeInput,
  RetryWorktreeInput,
  RestoredTask,
  Session,
  Task,
  TaskDone,
  TaskList,
  TaskUncommitted,
  TurnTaskInput,
  UncommittedFile,
  UnpinTaskInput,
  Worktree,
  WorktreePresence,
} from "@repo/sdk";
import type {
  ArchivedFlowConversation,
  FlowConversation,
  FlowConversationTask,
} from "@repo/sdk/task";

export {
  toChangeFlowCommand,
  toNewFlowCommand,
} from "@repo/host/rpc/mappers/flow-conversation.mapper";

type CoreWorktree = ListTasksTaskDto["worktree"];

type CoreSession = ListTasksTaskDto["sessions"][number];

function toTaskSession(session: CoreSession): Session {
  return {
    id: session.id,
    title: session.title,
    status: session.status,
    markedUnread: session.markedUnread,
    state: session.state,
    lastActiveAt: session.lastActiveAt.toISOString(),
    conversationMissing: session.conversationMissing,
  };
}

function toWorktree(worktree: CoreWorktree): Worktree {
  return {
    kind: worktree.kind,
    status: worktree.status,
    path: worktree.path,
    failure: worktree.failure,
  };
}

export function toListTasksQuery(): ListTasksQuery {
  return new ListTasksQuery();
}

export function toTask(task: ListTasksTaskDto): Task {
  return {
    id: task.id,
    title: task.title,
    orgId: task.orgId,
    pinned: task.pinned,
    pickedUp: task.pickedUp,
    sessions: task.sessions.map((session) => toTaskSession(session)),
    repoName: task.repoName,
    branch: task.branch,
    worktree: toWorktree(task.worktree),
    state: task.state,
  };
}

export function toCreatedTask(task: CreateTaskResponseDto): CreatedTask {
  return {
    id: task.id,
    title: task.title,
    orgId: task.orgId,
    pinned: task.pinned,
    pickedUp: task.pickedUp,
    sessions: task.sessions.map((session) => toTaskSession(session)),
    repoName: task.repoName,
    branch: task.branch,
    worktree: toWorktree(task.worktree),
    state: task.state,
    flowStep:
      task.flowStep === null
        ? null
        : task.flowStep.kind === "session"
          ? toSessionTarget(task.flowStep)
          : toStepRunTarget(task.flowStep),
  };
}

export function toFlowConversationTask(
  task: FlowConversationTaskResponseDto,
): FlowConversationTask {
  return {
    id: task.id,
    title: task.title,
    orgId: task.orgId,
    pinned: task.pinned,
    pickedUp: task.pickedUp,
    sessions: task.sessions.map((session) => toTaskSession(session)),
    repoName: task.repoName,
    branch: task.branch,
    worktree: toWorktree(task.worktree),
    state: task.state,
    flowStep:
      task.flowStep === null
        ? null
        : task.flowStep.kind === "session"
          ? toSessionTarget(task.flowStep)
          : toStepRunTarget(task.flowStep),
    flowId: task.flowId,
  };
}

export function toTaskList(list: ListTasksResponseDto): TaskList {
  return {
    tasks: list.tasks.map((task) => toTask(task)),
    flowConversations: list.flowConversations.map((conversation) =>
      toFlowConversation(conversation),
    ),
  };
}

function toFlowConversation(
  conversation: FlowConversationResponseDto,
): FlowConversation {
  return {
    task: toTask(conversation.task),
    sessionId: conversation.sessionId,
    flowId: conversation.flowId,
    flowName: conversation.flowName,
    level: conversation.level,
    path: conversation.path,
    request: conversation.request,
    purpose: conversation.purpose,
    written: conversation.written,
    startedAt: conversation.startedAt.toISOString(),
  };
}

export function toListArchivedQuery(): ListArchivedQuery {
  return new ListArchivedQuery();
}

function toArchivedTask(task: CoreArchivedTask): ArchivedTask {
  return {
    id: task.id,
    title: task.title,
    flowName: task.flowName,
    repoName: task.repoName,
    sessionCount: task.sessionCount,
    documentCount: task.documentCount,
    onCheckout: task.onCheckout,
    archivedAt: task.archivedAt.toISOString(),
  };
}

function toArchivedSession(session: CoreArchivedSession): ArchivedSession {
  return {
    id: session.id,
    title: session.title,
    taskId: session.taskId,
    taskTitle: session.taskTitle,
    repoName: session.repoName,
    archivedAt: session.archivedAt.toISOString(),
  };
}

function toArchivedFlowConversation(
  conversation: CoreArchivedFlowConversation,
): ArchivedFlowConversation {
  return {
    id: conversation.id,
    flowId: conversation.flowId,
    flowName: conversation.flowName,
    request: conversation.request,
    place: conversation.place,
    archivedAt: conversation.archivedAt.toISOString(),
  };
}

export function toArchived(list: ListArchivedResponseDto): ArchivedList {
  return {
    tasks: list.tasks.map((task) => toArchivedTask(task)),
    flowConversations: list.flowConversations.map((conversation) =>
      toArchivedFlowConversation(conversation),
    ),
    sessions: list.sessions.map((session) => toArchivedSession(session)),
  };
}

export function toMoveTaskCommand(input: MoveTaskInput): MoveTaskCommand {
  return new MoveTaskCommand({
    taskId: input.taskId,
    beforeTaskId: input.beforeTaskId,
  });
}

export function toCreateTaskCommand(input: CreateTaskInput): CreateTaskCommand {
  return new CreateTaskCommand({
    orgId: input.orgId,
    id: input.id,
    prompt: input.prompt,
    inputs: input.inputs === null ? null : { ...input.inputs },
    from: input.from,
    repoId: input.repoId,
    startRef: input.startRef,
    session: {
      id: input.session.id,
      model: input.session.model,
      effort: input.session.effort,
      permissionMode: input.session.permissionMode,
      fastMode: input.session.fastMode,
    },
  });
}

export function toRenameTaskCommand(input: RenameTaskInput): RenameTaskCommand {
  return new RenameTaskCommand({
    taskId: input.taskId,
    title: input.title,
  });
}

export function toTurnTaskCommand(input: TurnTaskInput): TurnTaskCommand {
  return new TurnTaskCommand({
    taskId: input.taskId,
    state: input.state,
  });
}

export function toPinTaskCommand(input: PinTaskInput): PinTaskCommand {
  return new PinTaskCommand({
    taskId: input.taskId,
  });
}

export function toMoveTaskToOrganisationCommand(
  input: MoveTaskToOrganisationInput,
): MoveTaskToOrganisationCommand {
  return new MoveTaskToOrganisationCommand({
    taskId: input.taskId,
    orgId: input.orgId,
  });
}

export function toUnpinTaskCommand(input: UnpinTaskInput): UnpinTaskCommand {
  return new UnpinTaskCommand({
    taskId: input.taskId,
  });
}

export function toArchiveTaskCommand(
  input: ArchiveTaskInput,
): ArchiveTaskCommand {
  return new ArchiveTaskCommand({
    taskId: input.taskId,
  });
}

export function toAwaitArchiveQuery(
  input: ArchiveTaskInput,
): AwaitArchiveQuery {
  return new AwaitArchiveQuery({
    taskId: input.taskId,
  });
}

export function toArchiveOutcome(
  settled: AwaitArchiveResponseDto,
): ArchiveOutcome {
  return {
    outcome: settled.outcome,
  };
}

export function toRestoreTaskCommand(
  input: RestoreTaskInput,
): RestoreTaskCommand {
  return new RestoreTaskCommand({
    taskId: input.taskId,
  });
}

export function toRestoredTask(
  restored: RestoredTaskResponseDto,
): RestoredTask {
  return {
    task: toTask(restored.task),
    sessionId: restored.sessionId,
  };
}

export function toGetRestoreRunQuery(
  input: RestoreTaskInput,
): GetRestoreRunQuery {
  return new GetRestoreRunQuery({
    taskId: input.taskId,
  });
}

function toRestoreRun(run: RestoreRunResponseDto): RestoreRun {
  return {
    kind: run.kind,
    step: run.step,
    failure:
      run.failure === null
        ? null
        : { cause: run.failure.cause, detail: run.failure.detail },
    sessionId: run.sessionId,
    worktree: {
      path: run.worktree.path,
      shown: run.worktree.shown,
      branch: run.worktree.branch,
      base: run.worktree.base,
    },
    documents: { count: run.documents.count, folder: run.documents.folder },
    port: run.port,
  };
}

export function toRestoreRunSnapshot(
  snapshot: RestoreRunSnapshotResponseDto,
): RestoreRunSnapshot {
  return {
    run: snapshot.run === null ? null : toRestoreRun(snapshot.run),
    next: snapshot.next,
  };
}

export function toAwaitRestoreQuery(
  input: RestoreTaskInput,
): AwaitRestoreQuery {
  return new AwaitRestoreQuery({
    taskId: input.taskId,
  });
}

export function toRestoreOutcome(
  settled: AwaitRestoreResponseDto,
): RestoreOutcome {
  return {
    outcome: settled.outcome,
    path: settled.outcome === "done" ? settled.path : null,
    shown: settled.outcome === "done" ? settled.shown : null,
    step: settled.outcome === "failed" ? settled.step : null,
    conflict: settled.conflict,
  };
}

export function toGetWorktreePresenceQuery(
  input: RestoreTaskInput,
): GetWorktreePresenceQuery {
  return new GetWorktreePresenceQuery({
    taskId: input.taskId,
  });
}

export function toWorktreePresence(
  presence: WorktreePresenceResponseDto,
): WorktreePresence {
  return {
    kind: presence.kind,
    shown: presence.kind === "missing" ? presence.shown : null,
    branch:
      presence.kind === "missing"
        ? {
            name: presence.branch.name,
            state: presence.branch.state,
            base: presence.branch.base,
          }
        : null,
  };
}

export function toRetryWorktreeCommand(
  input: RetryWorktreeInput,
): RetryWorktreeCommand {
  return new RetryWorktreeCommand({ taskId: input.taskId });
}

export function toRestoreWorktreeCommand(
  input: RestoreWorktreeInput,
): RestoreWorktreeCommand {
  return new RestoreWorktreeCommand({
    taskId: input.taskId,
    branch: input.branch,
  });
}

export function toListUncommittedQuery(
  input: ArchiveTaskInput,
): ListUncommittedQuery {
  return new ListUncommittedQuery({
    taskId: input.taskId,
  });
}

function toUncommittedFile(
  file: ListedUncommitted["files"][number],
): UncommittedFile {
  return {
    path: file.path,
    status: file.status,
    added: file.added,
    removed: file.removed,
  };
}

export function toTaskUncommitted(
  listed: ListUncommittedResponseDto,
): TaskUncommitted {
  return {
    uncommitted:
      listed.uncommitted.kind === "listed"
        ? {
            kind: listed.uncommitted.kind,
            files: listed.uncommitted.files.map((file) =>
              toUncommittedFile(file),
            ),
            total: listed.uncommitted.total,
          }
        : { kind: listed.uncommitted.kind },
    teardown: listed.teardown,
  };
}

export function toTaskDone(_done: void): TaskDone {
  return null;
}
