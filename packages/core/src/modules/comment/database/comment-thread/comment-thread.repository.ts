import { Inject, Injectable } from "@nestjs/common";
import { EventBus } from "@nestjs/cqrs";
import { readList } from "@repo/core/libs/async/read-list";
import type { AggregateID } from "@repo/core/libs/ddd/entity.base";
import { ArgumentInvalidException } from "@repo/core/libs/exceptions/exception";
import {
  bumpResolution,
  bumpRevision,
  byPathThenId,
  changedAmong,
  changedRows,
  commentsIn,
  idsToMatch,
  keptAmong,
  leftBehind,
  liveThreadEntry,
  movedEntries,
  myThreadsMatching,
  onDocument,
  outboxRows,
  placesOfComments,
  replyEntry,
  resolutionEntryOf,
  tasksToMove,
  theirThreadsMatching,
  type ThreadFilter,
  threadsNamed,
  updateComment,
  updateLiveThread,
  updatePulledComment,
  updatePulledThread,
  writtenBy,
  waitingAmong,
} from "@repo/core/modules/comment/database/comment-thread/comment-thread.model";
import type {
  CommentThreadRepositoryPort,
  CommentWriter,
  DocumentMove,
  PulledCommentThreads,
  TaskCommentsReturn,
  TaskWriter,
} from "@repo/core/modules/comment/database/comment-thread/comment-thread.repository.port";
import { writtenOver } from "@repo/core/modules/comment/database/comment-thread/member-comment.model";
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
    return (await this.findByIds([id])).at(0) ?? null;
  }

  public async findByIds(
    ids: readonly AggregateID[],
  ): Promise<CommentThreadAggregate[]> {
    return readList(ids, async (asked) =>
      this.withComments(await threadsNamed(this.db, asked)),
    );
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
    return this.findThreads({ ids: null, taskIds: [taskId], path });
  }

  public async findByTasks(
    taskIds: readonly string[],
  ): Promise<CommentThreadAggregate[]> {
    return readList(taskIds, (asked) =>
      this.findThreads({ ids: null, taskIds: asked, path: null }),
    );
  }

  public async save(
    threads: CommentThreadAggregate | readonly CommentThreadAggregate[],
  ): Promise<void> {
    const stored = [threads].flat().map((thread) => ({
      changed: thread.changed,
      ...this.#mapper.toPersistence(thread),
    }));
    const { threadRows, commentRows } = changedRows(stored);
    if (threadRows.length === 0 && commentRows.length === 0) {
      return;
    }
    await this.db.transaction().execute(async (trx) => {
      const open = await trx
        .selectFrom("comment_outbox_target")
        .select("org_id")
        .execute();
      const targets = new Set(open.map(({ org_id }) => org_id));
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
          .onConflict(updateLiveThread)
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
          .values(resolved.map(resolutionEntryOf))
          .onConflict(bumpResolution)
          .execute();
      }
      const entries = outboxRows({ threads: mine, comments: commentRows });
      const queued = entries.filter(({ org_id }) => targets.has(org_id));
      if (queued.length > 0) {
        await trx
          .insertInto("comment_outbox")
          .values(queued)
          .onConflict(bumpRevision)
          .execute();
      }
    });
    this.announce(changedAmong(stored));
  }

  public async applyRemote(pulled: PulledCommentThreads): Promise<void> {
    const { threads, strays, away } = pulled;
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
        .$call(waitingAmong(ids))
        .execute();
      const waiting = new Set(pending.map(({ row_id }) => row_id));
      const kept = await trx
        .selectFrom("comment_thread")
        .$call(keptAmong(ids))
        .execute();
      const { freeThreads, freeComments, theirThreads, theirComments, gone } =
        this.#mapper.splitPulled({ ...pulled, stored, waiting, kept });
      if (freeThreads.length > 0) {
        await trx
          .insertInto("comment_thread")
          .values(freeThreads)
          .onConflict(updatePulledThread)
          .execute();
      }
      if (freeComments.length > 0) {
        await trx
          .insertInto("comment")
          .values(freeComments)
          .onConflict(updatePulledComment)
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
          .$call(writtenOver(theirComments))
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
        .deleteFrom("member_comment_thread")
        .where("task_id", "in", taskIds)
        .returning("id")
        .execute();
      const ids = idsToMatch(threads);
      await trx
        .deleteFrom("member_comment")
        .where("thread_id", "in", ids)
        .execute();
    });
  }

  public async followTasks(tasks: readonly TaskWriter[]): Promise<void> {
    const writers = new Map(tasks.map((task) => [task.taskId, task]));
    const moved: string[] = [];
    await this.db.transaction().execute(async (trx) => {
      const placed = await trx
        .selectFrom("comment_thread")
        .select(["task_id", "org_id"])
        .union(placesOfComments)
        .execute();
      for (const { taskId, orgId, owner } of tasksToMove(tasks, placed)) {
        const threads = await trx
          .updateTable("comment_thread")
          .set(writtenBy({ orgId, owner }))
          .where("task_id", "=", taskId)
          .where("org_id", "<>", orgId)
          .returning(["id", "org_id"])
          .execute();
        const comments = await trx
          .updateTable("comment")
          .set({ org_id: orgId, owner })
          .where(leftBehind({ taskId, orgId, threadIds: idsToMatch(threads) }))
          .returning(["id", "org_id"])
          .execute();
        const target = await trx
          .selectFrom("comment_outbox_target")
          .select("org_id")
          .where("org_id", "=", orgId)
          .executeTakeFirst();
        const rows = outboxRows({ threads, comments });
        if (target !== undefined && rows.length > 0) {
          await trx
            .insertInto("comment_outbox")
            .values(rows)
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
        const to = writers.get(reply.task_id);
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

  public async returnTask(task: TaskCommentsReturn): Promise<void> {
    const { taskId, orgId, to } = task;
    const touched: string[] = [];
    await this.db.transaction().execute(async (trx) => {
      const theirs = await trx
        .deleteFrom("member_comment_thread")
        .where("task_id", "=", taskId)
        .where("org_id", "=", orgId)
        .returning("id")
        .execute();
      const mine = await trx
        .updateTable("comment_thread")
        .set(writtenBy(to))
        .where("task_id", "=", taskId)
        .returning("id")
        .execute();
      const replies = await trx
        .deleteFrom("comment")
        .where("thread_id", "in", idsToMatch(theirs))
        .returning("id")
        .execute();
      const comments = await trx
        .updateTable("comment")
        .set({ org_id: to.orgId, owner: to.owner })
        .where("thread_id", "in", idsToMatch(mine))
        .returning("id")
        .execute();
      await trx
        .deleteFrom("member_comment")
        .where("org_id", "=", orgId)
        .where("thread_id", "in", idsToMatch([...theirs, ...mine]))
        .execute();
      await trx
        .deleteFrom("comment_outbox")
        .where("org_id", "=", orgId)
        .where("row_id", "in", idsToMatch([...mine, ...replies, ...comments]))
        .execute();
      await trx
        .deleteFrom("comment_resolution_outbox")
        .where("org_id", "=", orgId)
        .where("thread_id", "in", idsToMatch(theirs))
        .execute();
      touched.push(...[...theirs, ...mine].map(({ id }) => id));
    });
    this.announce(touched);
  }

  public async moveDocument(move: DocumentMove): Promise<void> {
    const moved = await this.db.transaction().execute(async (trx) => {
      await trx
        .insertInto("comment_outbox")
        .columns(["org_id", "kind", "row_id", "revision"])
        .expression(movedEntries(trx, move))
        .onConflict(bumpRevision)
        .execute();
      return trx
        .updateTable("comment_thread")
        .set({ path: move.to, updated_at: move.at })
        .where(onDocument(move))
        .returning("id")
        .execute();
    });
    this.announce(moved.map(({ id }) => id));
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
    const result = await this.db.transaction().execute(async (trx) => {
      await trx
        .insertInto("comment_outbox")
        .columns(["org_id", "kind", "row_id", "revision"])
        .expression(liveThreadEntry(trx, thread))
        .onConflict(bumpRevision)
        .execute();
      return trx
        .updateTable("comment_thread")
        .set({ deleted_at: thread.deletedAt, updated_at: thread.updatedAt })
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
    const mine = await myThreadsMatching(this.db, filter).execute();
    const rows = await theirThreadsMatching(this.db, filter).execute();
    const theirs = rows.map((row) => this.#mapper.fromMemberThread(row));
    const threads = await this.withComments(
      [...mine, ...theirs].toSorted(byPathThenId),
    );
    return threads.filter((thread) => !thread.emptied);
  }

  private async withComments(
    rows: readonly Selectable<CommentThreadTable>[],
  ): Promise<CommentThreadAggregate[]> {
    const ids = rows.map(({ id }) => id);
    const written = await commentsIn(this.db, ids);
    return rows.map((thread) => {
      const comments = written.get(thread.id) ?? [];
      return this.#mapper.toDomain({ thread, comments });
    });
  }
}
