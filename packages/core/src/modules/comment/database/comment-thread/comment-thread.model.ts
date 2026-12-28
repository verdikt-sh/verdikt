import type {
  CommentWriter,
  DocumentMove,
  TaskWriter,
} from "@repo/core/modules/comment/database/comment-thread/comment-thread.repository.port";
import type { CommentDb } from "@repo/core/modules/comment/database/comment.tables";
import { CommentThreadMapper } from "@repo/core/modules/comment/mappers/comment-thread.mapper";
import type { MemberCommentThreadTable } from "@repo/db/sqlite/tables/member-comment-thread.table";
import type { CommentThreadTable } from "@repo/db/synced/tables/comment-thread.table";
import type { CommentTable } from "@repo/db/synced/tables/comment.table";
import {
  type Expression,
  type ExpressionBuilder,
  type Kysely,
  type OnConflictBuilder,
  type OnConflictDatabase,
  type OnConflictTables,
  type OnConflictUpdateBuilder,
  type Selectable,
  type SelectQueryBuilder,
  type SqlBool,
  sql,
} from "kysely";

export type CommentTables =
  CommentDb extends Kysely<infer Tables> ? Tables : never;

export type Bumped<Table extends keyof CommentTables> = OnConflictUpdateBuilder<
  OnConflictDatabase<CommentTables, Table>,
  OnConflictTables<Table>
>;

export interface ThreadFilter {
  ids: readonly string[] | null;
  taskIds: readonly string[] | null;
  path: string | null;
}

export function byPathThenId(
  left: Selectable<CommentThreadTable>,
  right: Selectable<CommentThreadTable>,
): number {
  return left.path.localeCompare(right.path) || left.id.localeCompare(right.id);
}

type ThreadRow = ExpressionBuilder<
  { comment_thread: { owner: string; resolved_by: string | null } },
  "comment_thread"
>;

interface ThreadWrite {
  org_id: string;
  owner: string;
  resolved_by: Expression<string | null>;
}

export function writtenBy(to: CommentWriter): (eb: ThreadRow) => ThreadWrite {
  return (eb: ThreadRow) => ({
    org_id: to.orgId,
    owner: to.owner,
    resolved_by: eb
      .case()
      .when("resolved_by", "=", eb.ref("owner"))
      .then(to.owner)
      .else(eb.ref("resolved_by"))
      .end(),
  });
}

export function leftBehind({
  taskId,
  orgId,
  threadIds,
}: {
  taskId: string;
  orgId: string;
  threadIds: readonly string[];
}): (eb: ExpressionBuilder<CommentTables, "comment">) => Expression<SqlBool> {
  return (eb) =>
    eb.or([
      eb("thread_id", "in", threadIds),
      eb.and([
        eb("org_id", "<>", orgId),
        eb(
          "thread_id",
          "in",
          eb
            .selectFrom("comment_thread")
            .select("comment_thread.id")
            .where("comment_thread.task_id", "=", taskId),
        ),
      ]),
    ]);
}

interface StoredThread {
  changed: ReadonlySet<string>;
  thread: Selectable<CommentThreadTable>;
  comments: readonly Selectable<CommentTable>[];
}

export function changedRows(stored: readonly StoredThread[]): {
  threadRows: Selectable<CommentThreadTable>[];
  commentRows: Selectable<CommentTable>[];
} {
  return {
    threadRows: stored
      .filter(({ changed, thread }) => changed.has(thread.id))
      .map(({ thread }) => thread),
    commentRows: stored.flatMap(({ changed, comments }) =>
      comments.filter((comment) => changed.has(comment.id)),
    ),
  };
}

type Placed = Pick<Selectable<CommentTable>, "id" | "org_id">;

export function outboxRows({
  threads,
  comments,
}: {
  threads: readonly Placed[];
  comments: readonly Placed[];
}): Selectable<CommentTables["comment_outbox"]>[] {
  return [
    ...threads.map((row) => ({ kind: "thread" as const, row })),
    ...comments.map((row) => ({ kind: "comment" as const, row })),
  ].map(({ kind, row }) => ({
    org_id: row.org_id,
    kind,
    row_id: row.id,
    revision: 1,
  }));
}

export function idsToMatch(
  rows: readonly Pick<Placed, "id">[],
): [string, ...string[]] {
  return ["", ...rows.map(({ id }) => id)];
}

export function bumpRevision(
  conflict: OnConflictBuilder<CommentTables, "comment_outbox">,
): Bumped<"comment_outbox"> {
  return conflict.columns(["org_id", "kind", "row_id"]).doUpdateSet({
    revision: sql`comment_outbox.revision + 1`,
  });
}

export function bumpResolution(
  conflict: OnConflictBuilder<CommentTables, "comment_resolution_outbox">,
): Bumped<"comment_resolution_outbox"> {
  return conflict.columns(["org_id", "thread_id"]).doUpdateSet((update) => ({
    resolved_at: update.ref("excluded.resolved_at"),
    updated_at: update.ref("excluded.updated_at"),
    revision: sql`comment_resolution_outbox.revision + 1`,
  }));
}

function updateThread(
  conflict: OnConflictBuilder<CommentTables, "comment_thread">,
  { moves }: { moves: boolean },
): Bumped<"comment_thread"> {
  return conflict.column("id").doUpdateSet((update) => ({
    visibility: update.ref("excluded.visibility"),
    updated_at: update.ref("excluded.updated_at"),
    deleted_at: update.ref("excluded.deleted_at"),
    anchor_json: update.ref("excluded.anchor_json"),
    resolved_at: update.ref("excluded.resolved_at"),
    resolved_by: update.ref("excluded.resolved_by"),
    ...(moves ? { path: update.ref("excluded.path") } : {}),
  }));
}

export function updateComment(
  conflict: OnConflictBuilder<CommentTables, "comment">,
): Bumped<"comment"> {
  return conflict
    .column("id")
    .doUpdateSet((update) => ({
      visibility: update.ref("excluded.visibility"),
      updated_at: update.ref("excluded.updated_at"),
      deleted_at: update.ref("excluded.deleted_at"),
      body: update.ref("excluded.body"),
      edited_at: update.ref("excluded.edited_at"),
      written_with: sql<
        string | null
      >`coalesce(excluded.written_with, case when comment.body = excluded.body then comment.written_with end)`,
    }))
    .whereRef("comment.thread_id", "=", "excluded.thread_id");
}

export function updateLiveThread(
  conflict: OnConflictBuilder<CommentTables, "comment_thread">,
): Bumped<"comment_thread"> {
  return updateThread(conflict, { moves: false }).where(
    "comment_thread.deleted_at",
    "is",
    null,
  );
}

export function updatePulledThread(
  conflict: OnConflictBuilder<CommentTables, "comment_thread">,
): Bumped<"comment_thread"> {
  return updateThread(conflict, { moves: true }).whereRef(
    "comment_thread.updated_at",
    "<>",
    "excluded.updated_at",
  );
}

export function updatePulledComment(
  conflict: OnConflictBuilder<CommentTables, "comment">,
): Bumped<"comment"> {
  return updateComment(conflict).whereRef(
    "comment.updated_at",
    "<>",
    "excluded.updated_at",
  );
}

export function waitingAmong(
  ids: readonly string[],
): (
  entries: SelectQueryBuilder<CommentTables, "comment_outbox", object>,
) => SelectQueryBuilder<CommentTables, "comment_outbox", { row_id: string }> {
  return (entries) =>
    entries
      .select("row_id")
      .where("row_id", "in", ["", ...ids])
      .unionAll((eb) =>
        eb
          .selectFrom("comment_resolution_outbox")
          .select("thread_id as row_id")
          .where("thread_id", "in", ["", ...ids]),
      );
}

export function keptAmong(
  ids: readonly string[],
): (
  threads: SelectQueryBuilder<CommentTables, "comment_thread", object>,
) => SelectQueryBuilder<
  CommentTables,
  "comment_thread",
  Pick<Selectable<CommentTable>, "id" | "org_id">
> {
  return (threads) =>
    threads
      .select(["id", "org_id"])
      .where("id", "in", ["", ...ids])
      .unionAll((eb) =>
        eb
          .selectFrom("comment")
          .select(["id", "org_id"])
          .where("id", "in", ["", ...ids]),
      );
}

export function myThreadsMatching(
  db: CommentDb,
  filter: ThreadFilter,
): SelectQueryBuilder<
  CommentTables,
  "comment_thread",
  Selectable<CommentThreadTable>
> {
  return db
    .selectFrom("comment_thread")
    .selectAll()
    .where("deleted_at", "is", null)
    .$if(filter.ids !== null, (query) =>
      query.where("id", "in", filter.ids ?? []),
    )
    .$if(filter.taskIds !== null, (query) =>
      query.where("task_id", "in", filter.taskIds ?? []),
    )
    .$if(filter.path !== null, (query) =>
      query.where("path", "=", filter.path ?? ""),
    );
}

export function theirThreadsMatching(
  db: CommentDb,
  filter: ThreadFilter,
): SelectQueryBuilder<
  CommentTables,
  "member_comment_thread" | "comment_outbox_target",
  Selectable<MemberCommentThreadTable>
> {
  return db
    .selectFrom("member_comment_thread")
    .innerJoin(
      "comment_outbox_target",
      "comment_outbox_target.org_id",
      "member_comment_thread.org_id",
    )
    .selectAll("member_comment_thread")
    .$if(filter.ids !== null, (query) =>
      query.where("member_comment_thread.id", "in", filter.ids ?? []),
    )
    .$if(filter.taskIds !== null, (query) =>
      query.where("member_comment_thread.task_id", "in", filter.taskIds ?? []),
    )
    .$if(filter.path !== null, (query) =>
      query.where("member_comment_thread.path", "=", filter.path ?? ""),
    );
}

export function replyEntry(
  trx: CommentDb,
  reply: { id: string; orgId: string },
): SelectQueryBuilder<
  CommentTables,
  "comment_outbox_target",
  { org_id: string; kind: "comment"; row_id: string; revision: number }
> {
  return trx
    .selectFrom("comment_outbox_target")
    .select([
      "org_id",
      sql<"comment">`'comment'`.as("kind"),
      sql<string>`${reply.id}`.as("row_id"),
      sql.lit(1).as("revision"),
    ])
    .where("org_id", "=", reply.orgId);
}

export function liveThreadEntry(
  trx: CommentDb,
  thread: { id: string; orgId: string },
): SelectQueryBuilder<
  CommentTables,
  "comment_outbox_target",
  { org_id: string; kind: "thread"; row_id: string; revision: number }
> {
  return trx
    .selectFrom("comment_outbox_target")
    .select([
      "org_id",
      sql<"thread">`'thread'`.as("kind"),
      sql<string>`${thread.id}`.as("row_id"),
      sql.lit(1).as("revision"),
    ])
    .where("org_id", "=", thread.orgId)
    .where((where) =>
      where.exists(
        where
          .selectFrom("comment_thread")
          .select("id")
          .where("id", "=", thread.id)
          .where("deleted_at", "is", null),
      ),
    );
}

type ThreadPlace = Pick<Selectable<CommentThreadTable>, "task_id" | "org_id">;

export function placesOfComments(
  eb: ExpressionBuilder<CommentTables, never>,
): SelectQueryBuilder<
  CommentTables,
  "comment" | "comment_thread",
  ThreadPlace
> {
  return eb
    .selectFrom("comment")
    .innerJoin("comment_thread", "comment_thread.id", "comment.thread_id")
    .select(["comment_thread.task_id", "comment.org_id"]);
}

export function tasksToMove(
  tasks: readonly TaskWriter[],
  placed: readonly ThreadPlace[],
): TaskWriter[] {
  const orgIds = Map.groupBy(placed, ({ task_id }) => task_id);
  return tasks.filter(({ taskId, orgId }) =>
    (orgIds.get(taskId) ?? []).some(({ org_id }) => org_id !== orgId),
  );
}

export async function threadsNamed(
  db: CommentDb,
  ids: readonly string[],
): Promise<Selectable<CommentThreadTable>[]> {
  const anywhere = { taskIds: null, path: null };
  const mine = await myThreadsMatching(db, { ...anywhere, ids }).execute();
  const found = new Set(mine.map(({ id }) => id));
  const others = ids.filter((id) => !found.has(id));
  if (others.length === 0) {
    return mine;
  }
  const theirs = await theirThreadsMatching(db, {
    ...anywhere,
    ids: others,
  }).execute();
  const mapper = new CommentThreadMapper();
  return [...mine, ...theirs.map((row) => mapper.fromMemberThread(row))];
}

export async function commentsIn(
  db: CommentDb,
  threadIds: readonly string[],
): Promise<ReadonlyMap<string, Selectable<CommentTable>[]>> {
  if (threadIds.length === 0) {
    return new Map();
  }
  const mine = await db
    .selectFrom("comment")
    .selectAll()
    .where("thread_id", "in", threadIds)
    .execute();
  const theirs = await db
    .selectFrom("member_comment")
    .innerJoin(
      "comment_outbox_target",
      "comment_outbox_target.org_id",
      "member_comment.org_id",
    )
    .selectAll("member_comment")
    .where("member_comment.thread_id", "in", threadIds)
    .execute();
  const mapper = new CommentThreadMapper();
  const comments = [
    ...mine,
    ...theirs.map((row) => mapper.fromMemberComment(row)),
  ].toSorted((left, right) => left.id.localeCompare(right.id));
  return Map.groupBy(comments, ({ thread_id: threadId }) => threadId);
}

export function onDocument({
  taskId,
  from,
}: Pick<DocumentMove, "taskId" | "from">): (
  eb: ExpressionBuilder<CommentTables, "comment_thread">,
) => Expression<SqlBool> {
  return (eb) =>
    eb.and([
      eb("comment_thread.task_id", "=", taskId),
      eb("comment_thread.path", "=", from),
      eb("comment_thread.deleted_at", "is", null),
    ]);
}

export function movedEntries(
  trx: CommentDb,
  move: Pick<DocumentMove, "taskId" | "from">,
): SelectQueryBuilder<
  CommentTables,
  "comment_thread",
  { org_id: string; kind: "thread"; row_id: string; revision: number }
> {
  return trx
    .selectFrom("comment_thread")
    .select([
      "org_id",
      sql<"thread">`'thread'`.as("kind"),
      "id as row_id",
      sql.lit(1).as("revision"),
    ])
    .where(onDocument(move))
    .where("org_id", "in", (eb) =>
      eb.selectFrom("comment_outbox_target").select("org_id"),
    );
}

export function resolutionEntryOf(
  row: Pick<
    Selectable<CommentThreadTable>,
    "id" | "org_id" | "resolved_at" | "updated_at"
  >,
): {
  org_id: string;
  thread_id: string;
  resolved_at: Date | null;
  updated_at: Date;
  revision: number;
} {
  return {
    org_id: row.org_id,
    thread_id: row.id,
    resolved_at: row.resolved_at,
    updated_at: row.updated_at,
    revision: 1,
  };
}

export function changedAmong(
  stored: readonly {
    changed: ReadonlySet<unknown>;
    thread: { id: string };
  }[],
): string[] {
  return stored
    .filter(({ changed }) => changed.size > 0)
    .map(({ thread }) => thread.id);
}
