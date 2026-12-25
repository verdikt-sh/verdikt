import { Inject, Injectable } from "@nestjs/common";
import { EventBus } from "@nestjs/cqrs";
import type { AggregateID } from "@repo/core/libs/ddd/entity.base";
import { ArgumentInvalidException } from "@repo/core/libs/exceptions/exception";
import {
  bumpResolution,
  bumpRevision,
  byPathThenId,
  commentsIn,
  leftBehind,
  liveThreadEntry,
  myThreadsMatching,
  replyEntry,
  tasksToMove,
  theirThreadsMatching,
  type ThreadFilter,
  updateComment,
  updateThread,
  writtenBy,
} from "@repo/core/modules/comment/database/comment-thread/comment-thread.model";
import type {
  CommentThreadRepositoryPort,
  CommentWriter,
  PulledCommentThreads,
  TaskWriter,
} from "@repo/core/modules/comment/database/comment-thread/comment-thread.repository.port";
import {
  COMMENT_DB,
  type CommentDb,
} from "@repo/core/modules/comment/database/comment.tables";
import { CommentThreadSavedEvent } from "@repo/core/modules/comment/domain/comment-thread/comment-thread-saved.event";
import { CommentThreadAggregate } from "@repo/core/modules/comment/domain/comment-thread/comment-thread.aggregate";
import {
  CommentIdTakenException,
  CommentThreadNotFoundException,
} from "@repo/core/modules/comment/domain/comment-thread/comment-thread.exceptions";
import { CommentThreadMapper } from "@repo/core/modules/comment/mappers/comment-thread.mapper";
import type { CommentThreadTable } from "@repo/db/synced/tables/comment-thread.table";
import type { Selectable } from "kysely";

@Injectable()
export class CommentThreadRepository implements CommentThreadRepositoryPort {
  readonly #mapper = new CommentThreadMapper();

  public constructor(
    @Inject(COMMENT_DB) private readonly db: CommentDb,
    private readonly events: EventBus,
  ) {}

  public async findAll(): Promise<CommentThreadAggregate[]> {
    const rows = await this.db
      .selectFrom("comment_thread")
      .selectAll()
      .where("deleted_at", "is", null)
      .orderBy("id")
      .execute();
    return this.withComments(rows);
  }

  public async getById(
    id: AggregateID,
  ): Promise<CommentThreadAggregate | null> {
    const mine = await this.myThreads({ id, taskId: null, path: null });
    const rows =
      mine.length > 0
        ? mine
        : await this.theirThreads({ id, taskId: null, path: null });
    const [found] = await this.withComments(rows);
    return found ?? null;
  }

  public async getByIdOrThrow(
    id: AggregateID,
  ): Promise<CommentThreadAggregate> {
    const thread = await this.getById(id);
    if (thread === null) {
      throw new CommentThreadNotFoundException(
        "the comment thread is not here",
      );
    }
    return thread;
  }

  public async findByDocument(
    taskId: string,
    path: string,
  ): Promise<CommentThreadAggregate[]> {
    return this.findThreads({ id: null, taskId, path });
  }

  public async findByTask(taskId: string): Promise<CommentThreadAggregate[]> {
    return this.findThreads({ id: null, taskId, path: null });
  }

  public async save(
    threads: CommentThreadAggregate | readonly CommentThreadAggregate[],
  ): Promise<void> {
    const saved =
      threads instanceof CommentThreadAggregate ? [threads] : threads;
    const stored = saved.map((thread) => ({
      changed: thread.changed,
      ...this.#mapper.toPersistence(thread),
    }));
    const threadRows = stored
      .filter(({ changed, thread }) => changed.has(thread.id))
      .map(({ thread }) => thread);
    const commentRows = stored.flatMap(({ changed, comments }) =>
      comments.filter((comment) => changed.has(comment.id)),
    );
    if (threadRows.length === 0 && commentRows.length === 0) {
      return;
    }
    await this.db.transaction().execute(async (trx) => {
      const targets = new Set(
        (
          await trx
            .selectFrom("comment_outbox_target")
            .select("org_id")
            .execute()
        ).map(({ org_id }) => org_id),
      );
      const held = await trx
        .selectFrom("member_comment_thread")
        .select("id")
        .where("id", "in", ["", ...threadRows.map(({ id }) => id)])
        .execute();
      const theirIds = new Set(held.map(({ id }) => id));
      const resolutions = threadRows.filter(
        ({ id, deleted_at }) => theirIds.has(id) && deleted_at === null,
      );
      const mine = threadRows.filter(({ id }) => !theirIds.has(id));
      if (mine.length > 0) {
        const written = await trx
          .insertInto("comment_thread")
          .values(mine)
          .onConflict((conflict) =>
            updateThread(conflict).where(
              "comment_thread.deleted_at",
              "is",
              null,
            ),
          )
          .returning("id")
          .execute();
        if (written.length !== mine.length) {
          throw new CommentIdTakenException(
            "a comment thread id is already used by a deleted thread",
          );
        }
      }
      if (commentRows.length > 0) {
        const written = await trx
          .insertInto("comment")
          .values(commentRows)
          .onConflict(updateComment)
          .returning("id")
          .execute();
        if (written.length !== commentRows.length) {
          throw new CommentIdTakenException(
            "a comment id is already used by a comment of another thread",
          );
        }
      }
      for (const row of resolutions) {
        await trx
          .updateTable("member_comment_thread")
          .set({ resolved_at: row.resolved_at, resolved_by: row.resolved_by })
          .where("id", "=", row.id)
          .execute();
      }
      const resolved = resolutions.filter(({ org_id }) => targets.has(org_id));
      if (resolved.length > 0) {
        await trx
          .insertInto("comment_resolution_outbox")
          .values(
            resolved.map((row) => ({
              org_id: row.org_id,
              thread_id: row.id,
              resolved_at: row.resolved_at,
              updated_at: row.updated_at,
              revision: 1,
            })),
          )
          .onConflict(bumpResolution)
          .execute();
      }
      const entries = [
        ...mine.map((row) => ({ kind: "thread" as const, row })),
        ...commentRows.map((row) => ({ kind: "comment" as const, row })),
      ].filter(({ row }) => targets.has(row.org_id));
      if (entries.length > 0) {
        await trx
          .insertInto("comment_outbox")
          .values(
            entries.map(({ kind, row }) => ({
              org_id: row.org_id,
              kind,
              row_id: row.id,
              revision: 1,
            })),
          )
          .onConflict(bumpRevision)
          .execute();
      }
    });
    this.announce(
      stored
        .filter(({ changed }) => changed.size > 0)
        .map(({ thread }) => thread.id),
    );
  }

  public async applyRemote({
    owner,
    threads,
    strays,
    away,
  }: PulledCommentThreads): Promise<void> {
    const stored = threads.map((thread) => this.#mapper.toPersistence(thread));
    const ids = stored.flatMap(({ thread, comments }) => [
      thread.id,
      ...comments.map(({ id }) => id),
    ]);
    if (ids.length === 0 && strays.length === 0 && away.length === 0) {
      return;
    }
    await this.db.transaction().execute(async (trx) => {
      const pending = await trx
        .selectFrom("comment_outbox")
        .select("row_id")
        .where("row_id", "in", ["", ...ids])
        .execute();
      const resolving = await trx
        .selectFrom("comment_resolution_outbox")
        .select("thread_id")
        .where("thread_id", "in", ["", ...ids])
        .execute();
      const waiting = new Set([
        ...pending.map(({ row_id }) => row_id),
        ...resolving.map(({ thread_id }) => thread_id),
      ]);
      const { freeThreads, freeComments, theirThreads, theirComments, gone } =
        this.#mapper.splitPulled({ stored, owner, waiting, strays, away });
      if (freeThreads.length > 0) {
        await trx
          .insertInto("comment_thread")
          .values(freeThreads)
          .onConflict((conflict) =>
            updateThread(conflict).whereRef(
              "comment_thread.updated_at",
              "<>",
              "excluded.updated_at",
            ),
          )
          .execute();
      }
      if (freeComments.length > 0) {
        await trx
          .insertInto("comment")
          .values(freeComments)
          .onConflict((conflict) =>
            updateComment(conflict).whereRef(
              "comment.updated_at",
              "<>",
              "excluded.updated_at",
            ),
          )
          .execute();
      }
      if (theirThreads.length > 0) {
        await trx
          .insertInto("member_comment_thread")
          .orReplace()
          .values(theirThreads)
          .execute();
      }
      if (theirComments.length > 0) {
        await trx
          .insertInto("member_comment")
          .orReplace()
          .values(theirComments)
          .execute();
      }
      await trx
        .deleteFrom("member_comment")
        .where("thread_id", "in", gone)
        .execute();
      await trx
        .deleteFrom("member_comment_thread")
        .where("id", "in", gone)
        .execute();
    });
  }

  public async forgetMemberTasks(taskIds: readonly string[]): Promise<void> {
    if (taskIds.length === 0) {
      return;
    }
    await this.db.transaction().execute(async (trx) => {
      const threads = await trx
        .selectFrom("member_comment_thread")
        .select("id")
        .where("task_id", "in", taskIds)
        .execute();
      const ids = ["", ...threads.map(({ id }) => id)];
      await trx
        .deleteFrom("member_comment")
        .where("thread_id", "in", ids)
        .execute();
      await trx
        .deleteFrom("member_comment_thread")
        .where("id", "in", ids)
        .execute();
    });
  }

  public async followTasks(tasks: readonly TaskWriter[]): Promise<void> {
    const moved: string[] = [];
    await this.db.transaction().execute(async (trx) => {
      const placed = await trx
        .selectFrom("comment_thread")
        .select(["task_id", "org_id"])
        .distinct()
        .execute();
      for (const { taskId, orgId, owner } of tasksToMove(tasks, placed)) {
        const threads = await trx
          .updateTable("comment_thread")
          .set(writtenBy({ orgId, owner }))
          .where("task_id", "=", taskId)
          .where("org_id", "<>", orgId)
          .returning("id")
          .execute();
        const ids = ["", ...threads.map(({ id }) => id)];
        const comments = await trx
          .updateTable("comment")
          .set({ org_id: orgId, owner })
          .where(leftBehind({ taskId, orgId, threadIds: ids }))
          .returning("id")
          .execute();
        const target = await trx
          .selectFrom("comment_outbox_target")
          .select("org_id")
          .where("org_id", "=", orgId)
          .executeTakeFirst();
        const rows = [
          ...threads.map(({ id }) => ({ kind: "thread" as const, row_id: id })),
          ...comments.map(({ id }) => ({
            kind: "comment" as const,
            row_id: id,
          })),
        ];
        if (target !== undefined && rows.length > 0) {
          await trx
            .insertInto("comment_outbox")
            .values(rows.map((row) => ({ ...row, org_id: orgId, revision: 1 })))
            .onConflict(bumpRevision)
            .execute();
        }
        moved.push(...threads.map(({ id }) => id));
      }
      const replies = await trx
        .selectFrom("comment")
        .innerJoin("member_comment_thread as thread", "thread.id", "thread_id")
        .select(["comment.id", "comment.org_id", "comment.thread_id"])
        .select(["thread.task_id", "thread.org_id as thread_org_id"])
        .execute();
      for (const reply of replies) {
        const to = tasks.find(({ taskId }) => taskId === reply.task_id);
        if (to === undefined || to.orgId === reply.org_id) {
          continue;
        }
        await trx
          .updateTable("comment")
          .set({ org_id: to.orgId, owner: to.owner })
          .where("id", "=", reply.id)
          .execute();
        await trx
          .deleteFrom("comment_outbox")
          .where("org_id", "=", reply.org_id)
          .where("kind", "=", "comment")
          .where("row_id", "=", reply.id)
          .execute();
        if (to.orgId === reply.thread_org_id) {
          await trx
            .insertInto("comment_outbox")
            .columns(["org_id", "kind", "row_id", "revision"])
            .expression(replyEntry(trx, { id: reply.id, orgId: to.orgId }))
            .onConflict(bumpRevision)
            .execute();
        }
        moved.push(reply.thread_id);
      }
    });
    this.announce([...new Set(moved)]);
  }

  public async leaveOrganisation(
    orgId: string,
    to: CommentWriter,
  ): Promise<void> {
    const threads = await this.db.transaction().execute(async (trx) => {
      for (const table of [
        "member_comment",
        "member_comment_thread",
        "comment_outbox",
        "comment_resolution_outbox",
      ] as const) {
        await trx.deleteFrom(table).where("org_id", "=", orgId).execute();
      }
      await trx
        .updateTable("comment")
        .set({ org_id: to.orgId, owner: to.owner })
        .where("org_id", "=", orgId)
        .execute();
      return trx
        .updateTable("comment_thread")
        .set(writtenBy(to))
        .where("org_id", "=", orgId)
        .returning("id")
        .execute();
    });
    this.announce(threads.map(({ id }) => id));
  }

  public async delete(thread: CommentThreadAggregate): Promise<boolean> {
    if (thread.deletedAt === null) {
      throw new ArgumentInvalidException(
        `comment thread ${thread.id} must be deleted before its repository deletes it`,
      );
    }
    const written = {
      deleted_at: thread.deletedAt,
      updated_at: thread.updatedAt,
    };
    const result = await this.db.transaction().execute(async (trx) => {
      await trx
        .insertInto("comment_outbox")
        .columns(["org_id", "kind", "row_id", "revision"])
        .expression(liveThreadEntry(trx, thread))
        .onConflict(bumpRevision)
        .execute();
      return trx
        .updateTable("comment_thread")
        .set(written)
        .where("id", "=", thread.id)
        .where("deleted_at", "is", null)
        .executeTakeFirst();
    });
    const deleted = result.numUpdatedRows > 0n;
    if (deleted) {
      this.announce([thread.id]);
    }
    return deleted;
  }

  private announce(threadIds: readonly string[]): void {
    this.events.publishAll(
      threadIds.map((threadId) => new CommentThreadSavedEvent(threadId)),
    );
  }

  private async findThreads(
    filter: ThreadFilter,
  ): Promise<CommentThreadAggregate[]> {
    const mine = await this.myThreads(filter);
    const theirs = await this.theirThreads(filter);
    const threads = await this.withComments(
      [...mine, ...theirs].toSorted(byPathThenId),
    );
    return threads.filter((thread) => !thread.emptied);
  }

  private myThreads(
    filter: ThreadFilter,
  ): Promise<Selectable<CommentThreadTable>[]> {
    return myThreadsMatching(this.db, filter).execute();
  }

  private async theirThreads(
    filter: ThreadFilter,
  ): Promise<Selectable<CommentThreadTable>[]> {
    const rows = await theirThreadsMatching(this.db, filter).execute();
    return rows.map((row) => this.#mapper.fromMemberThread(row));
  }

  private async withComments(
    rows: readonly Selectable<CommentThreadTable>[],
  ): Promise<CommentThreadAggregate[]> {
    if (rows.length === 0) {
      return [];
    }
    const threadIds = rows.map((row) => row.id);
    const { mine, theirs } = await commentsIn(this.db, threadIds);
    const comments = [
      ...mine,
      ...theirs.map((row) => this.#mapper.fromMemberComment(row)),
    ].toSorted((left, right) => left.id.localeCompare(right.id));
    return rows.map((thread) =>
      this.#mapper.toDomain({
        thread,
        comments: comments.filter((comment) => comment.thread_id === thread.id),
      }),
    );
  }
}
