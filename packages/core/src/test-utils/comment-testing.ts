import type { INestApplicationContext } from "@nestjs/common";
import { CommandBus } from "@nestjs/cqrs";
import { CreateCommentThreadCommand } from "@repo/core/modules/comment/commands/create-comment-thread/create-comment-thread.command";
import { DeleteCommentCommand } from "@repo/core/modules/comment/commands/delete-comment/delete-comment.command";
import { ReplyToCommentThreadCommand } from "@repo/core/modules/comment/commands/reply-to-comment-thread/reply-to-comment-thread.command";
import { ResolveCommentThreadCommand } from "@repo/core/modules/comment/commands/resolve-comment-thread/resolve-comment-thread.command";
import { CoreCommentModule } from "@repo/core/modules/comment/comment.module";
import {
  CommentService,
  type RemoteCommentRows,
} from "@repo/core/modules/comment/comment.service";
import {
  COMMENT_THREAD_REPOSITORY,
  type CommentThreadRepositoryPort,
} from "@repo/core/modules/comment/database/comment-thread/comment-thread.repository.port";
import {
  COMMENT_DB,
  type CommentDb,
} from "@repo/core/modules/comment/database/comment.tables";
import { CommentOutboxQueueService } from "@repo/core/modules/comment/services/comment-outbox-queue/comment-outbox-queue.service";
import { CreateTaskCommand } from "@repo/core/modules/task/commands/create-task/create-task.command";
import {
  TASK_DB,
  type TaskDb,
} from "@repo/core/modules/task/database/task.tables";
import { soloServerModules } from "@repo/core/test-utils/server-testing";
import {
  bootTaskCreation,
  firstSessionOf,
  type TaskCreationBed,
  type TaskCreationBedOptions,
} from "@repo/core/test-utils/task-creation-testing";
import type { CommentThreadTable } from "@repo/db/synced/tables/comment-thread.table";
import type { CommentTable } from "@repo/db/synced/tables/comment.table";
import type { Selectable } from "kysely";
import { vi } from "vitest";

export const COMMENT_TASK_ID = "0190a3c2-7b1e-7c00-8000-0000000000c1";

export interface CommentThreadWriting {
  threadId: string;
  taskId: string;
  path: string;
  commentIds: readonly [string, ...string[]];
}

export interface CommentPlace {
  threadId: string;
  commentId: string;
}

export function bootComments(
  options: TaskCreationBedOptions = {},
): Promise<TaskCreationBed> {
  return bootTaskCreation({
    ...options,
    imports: [
      ...soloServerModules(),
      CoreCommentModule,
      ...(options.imports ?? []),
    ],
  });
}

export async function createTaskOwnedBy(
  bed: TaskCreationBed,
  task: string | { taskId: string; orgId: string },
): Promise<{ org_id: string; owner: string }[]> {
  const { taskId, orgId } =
    typeof task === "string" ? { taskId: task, orgId: null } : task;
  const repo = await bed.addRepo({
    root: "/code/platform",
    userName: "Ada Lovelace",
    originHead: "origin/main",
    branches: ["main"],
  });
  await bed.commands.execute(
    new CreateTaskCommand({
      labels: [],
      withoutTools: [],
      askToolsOf: [],
      stepsAgent: null,
      startRef: null,
      inputs: null,
      from: "base",
      orgId,
      id: taskId,
      prompt: "Rate limit the public API",
      repoId: repo.id,
      session: firstSessionOf(taskId),
    }),
  );
  return bed.module
    .get<symbol, TaskDb>(TASK_DB)
    .selectFrom("task")
    .select(["org_id", "owner"])
    .execute();
}

export async function handCommentTo(
  context: Pick<INestApplicationContext, "get">,
  comment: { id: string; owner: string },
): Promise<void> {
  await context
    .get<symbol, CommentDb>(COMMENT_DB)
    .updateTable("comment")
    .set({ owner: comment.owner })
    .where("id", "=", comment.id)
    .execute();
}

export function failCommentsReturn(
  context: Pick<INestApplicationContext, "get">,
  error: Error,
): void {
  vi.spyOn(
    context.get<symbol, CommentThreadRepositoryPort>(COMMENT_THREAD_REPOSITORY),
    "returnTask",
  ).mockRejectedValueOnce(error);
}

type CommentRow = Pick<
  Selectable<CommentTable>,
  "id" | "org_id" | "owner" | "body" | "deleted_at"
>;

type CommentThreadRow = Pick<
  Selectable<CommentThreadTable>,
  "id" | "org_id" | "owner" | "path" | "anchor_json" | "deleted_at"
>;

export interface CommentRowsOnDevice {
  threads: CommentThreadRow[];
  comments: CommentRow[];
  memberThreads: { id: string }[];
  memberComments: { id: string }[];
}

export async function commentRowsOnDevice(
  context: Pick<INestApplicationContext, "get">,
): Promise<CommentRowsOnDevice> {
  const db = context.get<symbol, CommentDb>(COMMENT_DB);
  return {
    threads: await db
      .selectFrom("comment_thread")
      .select(["id", "org_id", "owner", "path", "anchor_json", "deleted_at"])
      .orderBy("id")
      .execute(),
    comments: await db
      .selectFrom("comment")
      .select(["id", "org_id", "owner", "body", "deleted_at"])
      .orderBy("id")
      .execute(),
    memberThreads: await db
      .selectFrom("member_comment_thread")
      .select("id")
      .execute(),
    memberComments: await db
      .selectFrom("member_comment")
      .select("id")
      .execute(),
  };
}

export async function writeCommentThread(
  commands: CommandBus,
  {
    threadId,
    taskId,
    path,
    commentIds: [first, ...replies],
    writtenWith = null,
  }: CommentThreadWriting & { writtenWith?: string | null },
): Promise<void> {
  await commands.execute(
    new CreateCommentThreadCommand({
      writtenWith,
      id: threadId,
      taskId,
      path,
      anchor: { unit: "block", exact: "the plan", prefix: null, suffix: null },
      comment: { id: first, body: "Why now?" },
    }),
  );
  for (const commentId of replies) {
    await replyInThread(commands, { threadId, commentId });
  }
}

export async function replyInThread(
  commands: CommandBus,
  { threadId, commentId }: CommentPlace,
): Promise<void> {
  await commands.execute(
    new ReplyToCommentThreadCommand({
      writtenWith: null,
      threadId,
      id: commentId,
      body: "Because.",
    }),
  );
}

export async function resolveThread(
  commands: CommandBus,
  threadId: string,
): Promise<void> {
  await commands.execute(new ResolveCommentThreadCommand({ threadId }));
}

export async function deleteComment(
  commands: CommandBus,
  { threadId, commentId }: CommentPlace,
): Promise<void> {
  await commands.execute(new DeleteCommentCommand({ threadId, commentId }));
}

export function sharedTasks(
  taskIds: readonly string[],
): RemoteCommentRows["places"] {
  return () =>
    Promise.resolve({
      shared: new Set(taskIds),
      away: new Set(),
      conversations: new Set(),
      mine: new Set(taskIds),
      mineAnywhere: new Set(taskIds),
      returned: new Set(),
    });
}

export interface TheirThreadPulling {
  orgId: string;
  owner: string;
  threadId: string;
  taskId: string;
}

export async function pullTheirThread(
  app: INestApplicationContext,
  { orgId, owner, threadId, taskId }: TheirThreadPulling,
): Promise<void> {
  const at = new Date().toISOString();
  await app.get(CommentService).applyRemote({
    orgId,
    owner,
    reached: 0,
    cursor: 0,
    threads: [
      {
        id: threadId,
        owner: `${owner}-colleague`,
        visibility: "organization",
        createdAt: at,
        updatedAt: at,
        deletedAt: null,
        taskId,
        path: "plan.md",
        anchor: {
          unit: "block",
          exact: "the plan",
          prefix: null,
          suffix: null,
        },
        resolvedAt: null,
        resolvedBy: null,
      },
    ],
    comments: [],
    places: sharedTasks([taskId]),
  });
}

export async function resolveTheirThread(
  app: INestApplicationContext,
  pulling: TheirThreadPulling,
): Promise<void> {
  await pullTheirThread(app, pulling);
  await resolveThread(app.get(CommandBus), pulling.threadId);
}

export interface TheirCommentsInput {
  orgId: string;
  owner: string;
  threads: readonly { threadId: string; taskId: string; path?: string }[];
  comments: readonly {
    id: string;
    threadId: string;
    deletedAt?: string | null;
  }[];
}

export async function pullTheirComments(
  app: INestApplicationContext,
  { orgId, owner, threads, comments }: TheirCommentsInput,
): Promise<void> {
  const at = new Date().toISOString();
  await app.get(CommentOutboxQueueService).open(orgId);
  await app.get(CommentService).applyRemote({
    orgId,
    owner,
    reached: 0,
    cursor: 0,
    threads: threads.map(({ threadId, taskId, path = "plan.md" }) => ({
      id: threadId,
      owner: `${owner}-colleague`,
      visibility: "organization",
      createdAt: at,
      updatedAt: at,
      deletedAt: null,
      taskId,
      path,
      anchor: { unit: "block", exact: "the plan", prefix: null, suffix: null },
      resolvedAt: null,
      resolvedBy: null,
    })),
    comments: comments.map(({ id, threadId, deletedAt = null }, index) => ({
      seq: index + 1,
      row: {
        id,
        owner: `${owner}-colleague`,
        visibility: "organization",
        createdAt: at,
        updatedAt: at,
        deletedAt,
        threadId,
        body: "Have a look.",
        editedAt: null,
      },
    })),
    places: sharedTasks(threads.map(({ taskId }) => taskId)),
  });
}
