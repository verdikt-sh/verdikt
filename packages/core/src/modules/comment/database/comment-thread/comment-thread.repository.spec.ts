import { Module } from "@nestjs/common";
import { CqrsModule, EventBus, ofType } from "@nestjs/cqrs";
import type { TestingModule } from "@nestjs/testing";
import { ArgumentInvalidException } from "@repo/core/libs/exceptions/exception";
import { CommentThreadRepository } from "@repo/core/modules/comment/database/comment-thread/comment-thread.repository";
import {
  COMMENT_THREAD_REPOSITORY,
  type CommentThreadRepositoryPort,
  type PulledCommentThreads,
} from "@repo/core/modules/comment/database/comment-thread/comment-thread.repository.port";
import {
  COMMENT_DB,
  type CommentDb,
} from "@repo/core/modules/comment/database/comment.tables";
import type { CommentAnchorProps } from "@repo/core/modules/comment/domain/comment-thread/comment-anchor.vo";
import { CommentThreadSavedEvent } from "@repo/core/modules/comment/domain/comment-thread/comment-thread-saved.event";
import {
  CommentThreadAggregate,
  type OpenCommentThreadInput,
} from "@repo/core/modules/comment/domain/comment-thread/comment-thread.aggregate";
import {
  CommentIdTakenException,
  CommentThreadNotFoundException,
} from "@repo/core/modules/comment/domain/comment-thread/comment-thread.exceptions";
import type { CommentEntity } from "@repo/core/modules/comment/domain/comment-thread/comment/comment.entity";
import {
  ANCHOR,
  CommentThreadMapper,
} from "@repo/core/modules/comment/mappers/comment-thread.mapper";
import { CoreDatabaseModule } from "@repo/core/modules/database/database.module";
import { createCoreTestingModule } from "@repo/core/test-utils/core-testing";
import { countQueries } from "@repo/core/test-utils/count-queries";
import {
  startDatabaseUnderTest,
  testDatabaseKind,
} from "@repo/core/test-utils/database-under-test";
import { sqliteMigrations } from "@repo/db/sqlite/sqlite.migrations";
import { sql } from "kysely";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

@Module({
  providers: [
    CoreDatabaseModule.provideTables(COMMENT_DB),
    {
      provide: COMMENT_THREAD_REPOSITORY,
      useClass: CommentThreadRepository,
    },
  ],
})
class CommentThreadFixtureModule {}

const TASK_ID = "0190a3c2-7b1e-7c00-8000-0000000000c1";
const OTHER_TASK_ID = "0190a3c2-7b1e-7c00-8000-0000000000c2";
const OPENED = new Date("2026-11-14T10:00:00.123Z");
const REPLIED = new Date("2026-11-14T11:30:00.456Z");
const AUTHOR = {
  orgId: "0190a3c2-7b1e-7c00-8000-0000000000a1",
  owner: "0190a3c2-7b1e-7c00-8000-0000000000a2",
};

const OUTBOX_ORG_ID = AUTHOR.orgId;
const MAPPER = new CommentThreadMapper();

let ids = 0;

function nextId(): string {
  ids += 1;
  return `0190a3c2-7b1e-7c00-8000-${ids.toString(16).padStart(12, "0")}`;
}

function opening(
  input: Partial<OpenCommentThreadInput> = {},
): OpenCommentThreadInput {
  return {
    writtenWith: null,
    id: nextId(),
    taskId: TASK_ID,
    path: "docs/plan.md",
    anchor: { unit: "block", exact: "the plan", prefix: null, suffix: null },
    comment: { id: nextId(), body: "Is this still true?" },
    author: AUTHOR,
    at: OPENED,
    ...input,
  };
}

function copyOf(
  thread: CommentThreadAggregate,
  change: { body?: string; writtenWith?: string | null } = {},
): CommentThreadAggregate {
  const stored = MAPPER.toPersistence(thread);
  return MAPPER.toDomain({
    thread: { ...stored.thread, updated_at: REPLIED },
    comments: stored.comments.map((comment) => ({
      ...comment,
      updated_at: REPLIED,
      body: change.body ?? comment.body,
      written_with:
        change.writtenWith === undefined ? null : change.writtenWith,
    })),
  });
}

describe.runIf(testDatabaseKind() === "sqlite")(
  "CommentThreadRepository, on SQLite only: the comment tables exist in the host's database alone",
  () => {
    let module: TestingModule;
    let threads: CommentThreadRepositoryPort;
    let db: CommentDb;

    beforeEach(async () => {
      const database = await startDatabaseUnderTest("sqlite");
      ({ module } = await createCoreTestingModule({
        dialect: database.dialect(),
        migrations: sqliteMigrations,
        imports: [CqrsModule.forRoot(), CommentThreadFixtureModule],
      }));
      threads = module.get<symbol, CommentThreadRepositoryPort>(
        COMMENT_THREAD_REPOSITORY,
      );
      db = module.get<symbol, CommentDb>(COMMENT_DB);
    });

    afterEach(async () => {
      await module.close();
    });

    async function entries(): Promise<unknown[]> {
      return db
        .selectFrom("comment_outbox")
        .select(["org_id", "kind", "row_id", "revision"])
        .orderBy("kind", "desc")
        .orderBy("row_id")
        .execute();
    }

    function announced(): string[] {
      const seen: string[] = [];
      module
        .get(EventBus)
        .pipe(ofType(CommentThreadSavedEvent))
        .subscribe((event) => seen.push(event.threadId));
      return seen;
    }

    async function idsIn(
      table: "comment_thread" | "member_comment_thread" | "member_comment",
    ): Promise<{ id: string }[]> {
      return db.selectFrom(table).select("id").execute();
    }

    async function ownRows(): Promise<unknown> {
      return {
        threads: await db.selectFrom("comment_thread").selectAll().execute(),
        comments: await db.selectFrom("comment").selectAll().execute(),
      };
    }

    async function outboxOpened(): Promise<void> {
      await db
        .insertInto("comment_outbox_target")
        .values({ org_id: OUTBOX_ORG_ID })
        .execute();
    }

    it("gives back a saved thread with its comments in order", async () => {
      const thread = CommentThreadAggregate.open(opening());
      const replyId = nextId();
      thread.reply({
        writtenWith: null,
        id: replyId,
        body: "Yes.",
        author: AUTHOR,
        at: REPLIED,
      });
      await threads.save(thread);

      const found = await threads.getById(thread.id);

      expect([
        found?.orgId,
        found?.owner,
        found?.visibility,
        found?.taskId,
        found?.path,
        found?.createdAt,
        found?.updatedAt,
        found?.resolvedAt,
        found?.resolvedBy,
        found?.deletedAt,
      ]).toEqual([
        AUTHOR.orgId,
        AUTHOR.owner,
        "organization",
        TASK_ID,
        "docs/plan.md",
        OPENED,
        OPENED,
        null,
        null,
        null,
      ]);
      expect(
        found?.comments.map((comment) => [
          comment.id,
          comment.owner,
          comment.body,
          comment.createdAt,
          comment.editedAt,
          comment.deletedAt,
        ]),
      ).toEqual([
        [
          thread.comments[0]?.id,
          AUTHOR.owner,
          "Is this still true?",
          OPENED,
          null,
          null,
        ],
        [replyId, AUTHOR.owner, "Yes.", REPLIED, null, null],
      ]);
      expect(found?.changed.size).toBe(0);
    });

    it.each<[string, CommentAnchorProps]>([
      [
        "no context",
        { unit: "block", exact: "the plan", prefix: null, suffix: null },
      ],
      [
        "empty context",
        { unit: "code", exact: "x = 1", prefix: "", suffix: "" },
      ],
      [
        "context and characters JSON escapes",
        {
          unit: "table-cell",
          exact: 'a "quoted"\n\\ cell',
          prefix: "é ",
          suffix: " 🙂",
        },
      ],
    ])("gives the anchor back exactly, with %s", async (_case, anchor) => {
      const thread = CommentThreadAggregate.open(opening({ anchor }));
      await threads.save(thread);

      const found = await threads.getById(thread.id);

      expect([
        found?.anchor.unit,
        found?.anchor.exact,
        found?.anchor.prefix,
        found?.anchor.suffix,
      ]).toEqual([anchor.unit, anchor.exact, anchor.prefix, anchor.suffix]);
    });

    it("writes only the reply's row when a reply is saved", async () => {
      const opened = CommentThreadAggregate.open(opening());
      await threads.save(opened);
      const thread = await threads.getById(opened.id);
      if (thread === null) {
        throw new Error("the thread was not saved");
      }
      const replyId = nextId();
      thread.reply({
        writtenWith: null,
        id: replyId,
        body: "Yes.",
        author: AUTHOR,
        at: REPLIED,
      });

      await threads.save(thread);

      const threadRow = await db
        .selectFrom("comment_thread")
        .select("updated_at")
        .executeTakeFirstOrThrow();
      const commentRows = await db
        .selectFrom("comment")
        .select(["id", "updated_at"])
        .orderBy("id")
        .execute();
      expect(threadRow.updated_at).toEqual(OPENED);
      expect(commentRows).toEqual([
        { id: opened.comments[0]?.id, updated_at: OPENED },
        { id: replyId, updated_at: REPLIED },
      ]);
    });

    it("refuses a reply whose id is a comment of another thread, and writes nothing", async () => {
      const other = CommentThreadAggregate.open(opening());
      const thread = CommentThreadAggregate.open(opening());
      await threads.save([other, thread]);
      const before = await db.selectFrom("comment").selectAll().execute();
      const read = await threads.getByIdOrThrow(thread.id);
      read.reply({
        writtenWith: null,
        id: other.comments[0]?.id ?? "",
        body: "Overwritten.",
        author: AUTHOR,
        at: REPLIED,
      });

      await expect(threads.save(read)).rejects.toThrow(CommentIdTakenException);

      await expect(
        db.selectFrom("comment").selectAll().execute(),
      ).resolves.toEqual(before);
    });

    it("edits and deletes a comment of the same thread in place", async () => {
      const thread = CommentThreadAggregate.open(opening());
      const replyId = nextId();
      thread.reply({
        writtenWith: null,
        id: replyId,
        body: "Yes.",
        author: AUTHOR,
        at: OPENED,
      });
      await threads.save(thread);
      const read = await threads.getByIdOrThrow(thread.id);
      read.editComment({
        writtenWith: null,
        commentId: replyId,
        body: "No.",
        by: AUTHOR.owner,
        at: REPLIED,
      });
      read.deleteComment({
        commentId: thread.comments[0]?.id ?? "",
        by: AUTHOR.owner,
        at: REPLIED,
      });

      await threads.save(read);

      const found = await threads.getByIdOrThrow(thread.id);
      expect(
        found.comments.map((comment) => [
          comment.body,
          comment.editedAt,
          comment.deletedAt,
        ]),
      ).toEqual([
        ["", null, REPLIED],
        ["No.", REPLIED, null],
      ]);
    });

    it("refuses a new thread whose id is a deleted thread, and writes nothing", async () => {
      const gone = CommentThreadAggregate.open(opening());
      await threads.save(gone);
      await db
        .updateTable("comment_thread")
        .set({ deleted_at: REPLIED })
        .where("id", "=", gone.id)
        .execute();
      const before = await db
        .selectFrom("comment_thread")
        .selectAll()
        .execute();
      const commentsBefore = await db
        .selectFrom("comment")
        .selectAll()
        .execute();
      const again = CommentThreadAggregate.open(
        opening({
          id: gone.id,
          taskId: OTHER_TASK_ID,
          path: "docs/other.md",
        }),
      );

      await expect(threads.save(again)).rejects.toThrow(
        CommentIdTakenException,
      );

      await expect(
        db.selectFrom("comment_thread").selectAll().execute(),
      ).resolves.toEqual(before);
      await expect(
        db.selectFrom("comment").selectAll().execute(),
      ).resolves.toEqual(commentsBefore);
      await expect(threads.getById(gone.id)).resolves.toBeNull();
    });

    it("brings a reply left under another organisation back to the one of its task", async () => {
      const thread = CommentThreadAggregate.open(opening());
      const reply = nextId();
      thread.reply({
        writtenWith: null,
        id: reply,
        body: "Left behind",
        author: { orgId: nextId(), owner: nextId() },
        at: REPLIED,
      });
      await threads.save(thread);

      await threads.followTasks([{ taskId: TASK_ID, ...AUTHOR }]);

      const kept = await threads.getByIdOrThrow(thread.id);
      expect(
        kept.comments.map(({ orgId, owner }) => ({ orgId, owner })),
      ).toEqual([AUTHOR, AUTHOR]);
    });

    it("writes nothing for threads nothing changed", async () => {
      const opened = CommentThreadAggregate.open(opening());
      await threads.save([opened]);
      const read = await threads.getById(opened.id);
      if (read === null) {
        throw new Error("the thread was not saved");
      }
      await db.deleteFrom("comment").execute();

      await threads.save([read]);

      await expect(
        db.selectFrom("comment").selectAll().execute(),
      ).resolves.toEqual([]);
    });

    it("finds the live threads of one document only", async () => {
      const first = CommentThreadAggregate.open(opening());
      const second = CommentThreadAggregate.open(opening());
      const otherPath = CommentThreadAggregate.open(
        opening({ path: "docs/other.md" }),
      );
      const otherTask = CommentThreadAggregate.open(
        opening({ taskId: OTHER_TASK_ID }),
      );
      const gone = CommentThreadAggregate.open(opening());
      await threads.save([first, second, otherPath, otherTask, gone]);
      await db
        .updateTable("comment_thread")
        .set({ deleted_at: REPLIED })
        .where("id", "=", gone.id)
        .execute();

      const found = await threads.findByDocument(TASK_ID, "docs/plan.md");

      expect(found.map((thread) => thread.id)).toEqual([first.id, second.id]);
      expect(found.map((thread) => thread.comments.length)).toEqual([1, 1]);
      await expect(
        threads.findByDocument(TASK_ID, "docs/none.md"),
      ).resolves.toEqual([]);
      await expect(threads.getById(gone.id)).resolves.toBeNull();
      await expect(
        threads.findAll().then((all) => all.map((thread) => thread.id)),
      ).resolves.toEqual([first.id, second.id, otherPath.id, otherTask.id]);
    });

    it("finds the live threads of one task, by document then by id", async () => {
      const later = CommentThreadAggregate.open(opening());
      const earlier = CommentThreadAggregate.open(
        opening({ path: "docs/brief.md" }),
      );
      const otherTask = CommentThreadAggregate.open(
        opening({ taskId: OTHER_TASK_ID }),
      );
      const gone = CommentThreadAggregate.open(opening());
      await threads.save([later, earlier, otherTask, gone]);
      await db
        .updateTable("comment_thread")
        .set({ deleted_at: REPLIED })
        .where("id", "=", gone.id)
        .execute();

      const found = await threads.findByTasks([TASK_ID]);

      expect(found.map((thread) => thread.id)).toEqual([earlier.id, later.id]);
      expect(found.map((thread) => thread.comments.length)).toEqual([1, 1]);
      await expect(threads.findByTasks([nextId()])).resolves.toEqual([]);
    });

    it("gives back a live thread, or refuses one that is not here or deleted", async () => {
      const live = CommentThreadAggregate.open(opening());
      const gone = CommentThreadAggregate.open(opening());
      await threads.save([live, gone]);
      await db
        .updateTable("comment_thread")
        .set({ deleted_at: REPLIED })
        .where("id", "=", gone.id)
        .execute();

      await expect(
        threads.getByIdOrThrow(live.id).then((thread) => thread.id),
      ).resolves.toBe(live.id);
      await expect(threads.getByIdOrThrow(gone.id)).rejects.toThrow(
        CommentThreadNotFoundException,
      );
      await expect(threads.getByIdOrThrow(nextId())).rejects.toThrow(
        CommentThreadNotFoundException,
      );
    });

    it("gives back the threads of a list that are here, mine and theirs, however long the list is", async () => {
      await outboxOpened();
      const mine = CommentThreadAggregate.open(opening());
      const gone = CommentThreadAggregate.open(opening());
      await threads.save([mine, gone]);
      await db
        .updateTable("comment_thread")
        .set({ deleted_at: REPLIED })
        .where("id", "=", gone.id)
        .execute();
      const theirs = CommentThreadAggregate.open(
        opening({ author: { ...AUTHOR, owner: nextId() } }),
      );
      await threads.applyRemote(pulledRows([theirs], AUTHOR.owner));
      const unknown = Array.from({ length: 40_000 }, () => nextId());

      const found = await threads.findByIds([
        theirs.id,
        ...unknown,
        gone.id,
        mine.id,
        mine.id,
      ]);

      expect(
        new Map(found.map(({ id, comments }) => [id, comments.length])),
      ).toEqual(
        new Map([
          [mine.id, 1],
          [theirs.id, 1],
        ]),
      );
      expect(found).toHaveLength(2);
      await expect(threads.findByIds([])).resolves.toEqual([]);
    });

    it("refuses to delete a thread that is not deleted", async () => {
      const thread = CommentThreadAggregate.open(opening());

      await expect(threads.delete(thread)).rejects.toThrow(
        ArgumentInvalidException,
      );
    });

    it("writes only the deletion of a deleted thread, once", async () => {
      const thread = CommentThreadAggregate.open(opening());
      await threads.save(thread);
      const mapper = new CommentThreadMapper();
      const stored = mapper.toPersistence(thread);
      const deleted = mapper.toDomain({
        thread: { ...stored.thread, deleted_at: REPLIED, updated_at: REPLIED },
        comments: stored.comments,
      });

      await expect(threads.delete(deleted)).resolves.toBe(true);
      await expect(threads.delete(deleted)).resolves.toBe(false);

      const row = await db
        .selectFrom("comment_thread")
        .select(["deleted_at", "updated_at"])
        .executeTakeFirstOrThrow();
      expect(row).toEqual({ deleted_at: REPLIED, updated_at: REPLIED });
    });

    it("puts nothing in the outbox alone, and still announces the write", async () => {
      const seen = announced();
      const thread = CommentThreadAggregate.open(opening());

      await threads.save(thread);

      await expect(entries()).resolves.toEqual([]);
      expect(seen).toEqual([thread.id]);
    });

    it("puts the thread and its first comment in the outbox once it is open", async () => {
      await outboxOpened();
      const thread = CommentThreadAggregate.open(opening());

      await threads.save(thread);

      await expect(entries()).resolves.toEqual([
        {
          org_id: OUTBOX_ORG_ID,
          kind: "thread",
          row_id: thread.id,
          revision: 1,
        },
        {
          org_id: OUTBOX_ORG_ID,
          kind: "comment",
          row_id: thread.comments[0]?.id,
          revision: 1,
        },
      ]);
    });

    it("puts only the reply in the outbox when only a reply changes the thread", async () => {
      const thread = CommentThreadAggregate.open(opening());
      await threads.save(thread);
      await outboxOpened();
      const found = await threads.getById(thread.id);
      const replyId = nextId();
      found?.reply({
        writtenWith: null,
        id: replyId,
        body: "Yes.",
        author: AUTHOR,
        at: REPLIED,
      });

      if (found) await threads.save(found);

      await expect(entries()).resolves.toEqual([
        {
          org_id: OUTBOX_ORG_ID,
          kind: "comment",
          row_id: replyId,
          revision: 1,
        },
      ]);
    });

    it("puts the deletion of a thread in the outbox once, and announces it", async () => {
      const thread = CommentThreadAggregate.open(opening());
      await threads.save(thread);
      await outboxOpened();
      const mapper = new CommentThreadMapper();
      const stored = mapper.toPersistence(thread);
      const deleted = mapper.toDomain({
        thread: { ...stored.thread, deleted_at: REPLIED, updated_at: REPLIED },
        comments: stored.comments,
      });
      const seen = announced();

      await threads.delete(deleted);
      await threads.delete(deleted);

      await expect(entries()).resolves.toEqual([
        {
          org_id: OUTBOX_ORG_ID,
          kind: "thread",
          row_id: thread.id,
          revision: 1,
        },
      ]);
      expect(seen).toEqual([thread.id]);
    });

    it("writes neither the thread nor an entry, and announces nothing, when the transaction fails", async () => {
      await outboxOpened();
      await sql`create trigger refuse_outbox before insert on comment_outbox begin select raise(abort, 'refused'); end`.execute(
        db,
      );
      const seen = announced();
      const thread = CommentThreadAggregate.open(opening());

      await expect(threads.save(thread)).rejects.toThrow(/refused/u);

      await expect(threads.getById(thread.id)).resolves.toBeNull();
      expect(seen).toEqual([]);
    });

    it("asks the database as often for fifty tasks already in their organisation as for one, and moves the threads of a task that left it", async () => {
      const home = { taskId: TASK_ID, ...AUTHOR };
      const moved = CommentThreadAggregate.open(
        opening({ taskId: OTHER_TASK_ID }),
      );
      await threads.save([CommentThreadAggregate.open(opening()), moved]);
      const settled = Array.from({ length: 49 }, () => ({
        taskId: nextId(),
        ...AUTHOR,
      }));
      await threads.save(
        settled.map(({ taskId }) =>
          CommentThreadAggregate.open(opening({ taskId })),
        ),
      );
      const queries = countQueries();
      const counted = new CommentThreadRepository(
        db.withPlugin(queries.plugin),
        module.get(EventBus),
      );
      const seen = announced();

      await counted.followTasks([home]);
      const forOne = queries.taken();
      await counted.followTasks([home, ...settled]);

      expect(queries.taken()).toBe(forOne);
      expect(seen).toEqual([]);

      const elsewhere = { orgId: nextId(), owner: nextId() };
      await counted.followTasks([
        home,
        ...settled,
        { taskId: OTHER_TASK_ID, ...elsewhere },
      ]);

      expect(seen).toEqual([moved.id]);
      const followed = await threads.getById(moved.id);
      expect([
        followed?.orgId,
        followed?.owner,
        followed?.comments[0]?.owner,
      ]).toEqual([elsewhere.orgId, elsewhere.owner, elsewhere.owner]);
    });

    it.each([
      { to: "their organisation, and queues them there once", open: true },
      { to: "Personal, and queues nothing", open: false },
    ])(
      "brings the threads left behind by their task, a deleted one included, back to $to",
      async ({ open }) => {
        const left = { orgId: nextId(), owner: nextId() };
        const live = CommentThreadAggregate.open(opening({ author: left }));
        const gone = CommentThreadAggregate.open(opening({ author: left }));
        await threads.save([live, gone]);
        await db
          .updateTable("comment_thread")
          .set({ deleted_at: REPLIED })
          .where("id", "=", gone.id)
          .execute();
        if (open) {
          await outboxOpened();
        }

        await threads.followTasks([{ taskId: TASK_ID, ...AUTHOR }]);
        const queued = await entries();
        await threads.followTasks([{ taskId: TASK_ID, ...AUTHOR }]);

        const rows = await Promise.all([
          db.selectFrom("comment_thread").select(["org_id", "owner"]).execute(),
          db.selectFrom("comment").select(["org_id", "owner"]).execute(),
        ]);
        expect(rows.flat()).toEqual(
          Array.from({ length: 4 }, () => ({
            org_id: AUTHOR.orgId,
            owner: AUTHOR.owner,
          })),
        );
        expect(queued).toHaveLength(open ? 4 : 0);
        await expect(entries()).resolves.toEqual(queued);
      },
    );

    describe("keeping the threads of another member apart", () => {
      const GRACE = { orgId: OUTBOX_ORG_ID, owner: "grace" };
      const ME = { orgId: OUTBOX_ORG_ID, owner: AUTHOR.owner };

      it("has my reply in their thread follow its task, and queues it once", async () => {
        const pulled = await theirThread();
        const found = await threads.getByIdOrThrow(pulled.id);
        const replyId = nextId();
        found.reply({
          writtenWith: null,
          id: replyId,
          body: "Done.",
          author: { orgId: nextId(), owner: nextId() },
          at: REPLIED,
        });
        await threads.save(found);
        await db.deleteFrom("comment_outbox").execute();

        await threads.followTasks([{ taskId: TASK_ID, ...ME }]);
        await threads.followTasks([{ taskId: TASK_ID, ...ME }]);

        await expect(
          db.selectFrom("comment").select(["id", "org_id", "owner"]).execute(),
        ).resolves.toEqual([
          { id: replyId, org_id: ME.orgId, owner: ME.owner },
        ]);
        await expect(entries()).resolves.toEqual([
          { org_id: ME.orgId, kind: "comment", row_id: replyId, revision: 1 },
        ]);
      });

      async function theirThread(): Promise<CommentThreadAggregate> {
        await outboxOpened();
        const pulled = CommentThreadAggregate.open(opening({ author: GRACE }));
        await threads.applyRemote(pulledRows([pulled], ME.owner));
        return pulled;
      }

      it("returns the comments of one task, drops what another member wrote on it, and leaves another task alone", async () => {
        const PERSONAL = { orgId: nextId(), owner: nextId() };
        const pulled = await theirThread();
        const mine = CommentThreadAggregate.open(opening({ author: ME }));
        const elsewhere = CommentThreadAggregate.open(
          opening({ author: ME, taskId: OTHER_TASK_ID }),
        );
        const reply = nextId();
        const found = await threads.getByIdOrThrow(pulled.id);
        found.reply({
          writtenWith: null,
          id: reply,
          body: "Done.",
          author: ME,
          at: REPLIED,
        });
        await threads.save([mine, elsewhere, found]);
        const seen = announced();

        await threads.returnTask({
          taskId: TASK_ID,
          orgId: ME.orgId,
          to: PERSONAL,
        });

        const left = await threads.findByTasks([TASK_ID]);
        expect(
          left.map(({ id, orgId, owner }) => ({ id, orgId, owner })),
        ).toEqual([{ id: mine.id, ...PERSONAL }]);
        expect(left[0]?.comments[0]).toMatchObject(PERSONAL);
        await expect(
          db
            .selectFrom("comment")
            .select("id")
            .where("id", "=", reply)
            .execute(),
        ).resolves.toEqual([]);
        await expect(idsIn("member_comment_thread")).resolves.toEqual([]);
        await expect(idsIn("member_comment")).resolves.toEqual([]);
        await expect(entries()).resolves.toMatchObject([
          { kind: "thread", row_id: elsewhere.id },
          { kind: "comment", row_id: elsewhere.comments[0]?.id },
        ]);
        expect(seen.toSorted()).toEqual([mine.id, pulled.id].toSorted());
      });

      it("reads their thread, their comment and my reply to it as one thread, next to mine, and keeps them out of my own tables", async () => {
        const pulled = await theirThread();
        const mine = CommentThreadAggregate.open(opening({ author: ME }));
        await threads.save(mine);
        const found = await threads.getById(pulled.id);
        const replyId = nextId();
        found?.reply({
          writtenWith: null,
          id: replyId,
          body: "Done.",
          author: ME,
          at: REPLIED,
        });
        if (found !== null) {
          await threads.save(found);
        }

        const shown = await threads.findByTasks([TASK_ID]);

        expect(shown.map(({ id }) => id).toSorted()).toEqual(
          [pulled.id, mine.id].toSorted(),
        );
        expect(
          shown
            .find(({ id }) => id === pulled.id)
            ?.comments.map(({ owner }) => owner),
        ).toEqual([GRACE.owner, ME.owner]);
        await expect(idsIn("comment_thread")).resolves.toEqual([
          { id: mine.id },
        ]);
        await expect(idsIn("member_comment_thread")).resolves.toEqual([
          { id: pulled.id },
        ]);
      });

      it("gives back the same thread when the same rows are pulled again, and keeps my reply to it", async () => {
        const pulled = await theirThread();
        const found = await threads.getById(pulled.id);
        found?.reply({
          writtenWith: null,
          id: nextId(),
          body: "Done.",
          author: ME,
          at: REPLIED,
        });
        if (found !== null) {
          await threads.save(found);
        }

        await threads.applyRemote(pulledRows([pulled], ME.owner));
        await threads.applyRemote(pulledRows([pulled], ME.owner));

        const again = await threads.getById(pulled.id);
        expect(again?.comments.map(({ owner }) => owner)).toEqual([
          GRACE.owner,
          ME.owner,
        ]);
      });

      it("resolves their thread at once, queues the resolution apart, and keeps it while it waits even when an older row is pulled", async () => {
        const pulled = await theirThread();
        const found = await threads.getById(pulled.id);
        found?.resolve(ME.owner, REPLIED);
        if (found !== null) {
          await threads.save(found);
        }

        await threads.applyRemote(pulledRows([pulled], ME.owner));

        const again = await threads.getById(pulled.id);
        expect([again?.resolvedAt, again?.resolvedBy]).toEqual([
          REPLIED,
          ME.owner,
        ]);
        await expect(entries()).resolves.toEqual([]);
        await expect(
          db
            .selectFrom("comment_resolution_outbox")
            .select(["thread_id", "resolved_at", "revision"])
            .execute(),
        ).resolves.toEqual([
          { thread_id: pulled.id, resolved_at: REPLIED, revision: 1 },
        ]);
      });

      it("removes their thread its author deleted", async () => {
        const pulled = await theirThread();
        const deleted = MAPPER.toDomain({
          thread: {
            ...MAPPER.toPersistence(pulled).thread,
            deleted_at: REPLIED,
          },
          comments: [],
        });

        await threads.applyRemote(pulledRows([deleted], ME.owner));

        await expect(threads.getById(pulled.id)).resolves.toBeNull();
      });

      it("forgets their threads and their comments with their task, and keeps my own rows and the resolution still to send", async () => {
        const pulled = await theirThread();
        const found = await threads.getById(pulled.id);
        found?.reply({
          writtenWith: null,
          id: nextId(),
          body: "Done.",
          author: ME,
          at: REPLIED,
        });
        found?.resolve(ME.owner, REPLIED);
        if (found !== null) {
          await threads.save(found);
        }
        const other = CommentThreadAggregate.open(
          opening({ author: GRACE, taskId: OTHER_TASK_ID }),
        );
        await threads.applyRemote(pulledRows([other], ME.owner));

        await threads.forgetMemberTasks([TASK_ID]);

        await expect(threads.getById(pulled.id)).resolves.toBeNull();
        await expect(idsIn("member_comment_thread")).resolves.toEqual([
          { id: other.id },
        ]);
        await expect(
          db
            .selectFrom("comment_resolution_outbox")
            .select("thread_id")
            .execute(),
        ).resolves.toEqual([{ thread_id: pulled.id }]);
        await expect(
          db.selectFrom("comment").select("owner").execute(),
        ).resolves.toEqual([{ owner: ME.owner }]);
      });

      it("keeps their comment pulled before its thread, unread until the thread lands", async () => {
        await outboxOpened();
        const pulled = CommentThreadAggregate.open(opening({ author: GRACE }));
        const comment = firstCommentOf(pulled);

        await threads.applyRemote({
          owner: ME.owner,
          threads: [],
          strays: [MAPPER.toStray({ threadId: pulled.id, comment })],
          away: [],
          threadsOnMyTasks: new Set(),
        });
        const early = await threads.getById(pulled.id);
        await threads.applyRemote(
          pulledRows([MAPPER.withComments(pulled, [])], ME.owner),
        );

        expect(early).toBeNull();
        const landed = await threads.getById(pulled.id);
        expect(landed?.comments.map(({ id }) => id)).toEqual([comment.id]);
      });

      it("lets go of their thread and its comments once its task is out of the window", async () => {
        const pulled = await theirThread();

        await threads.applyRemote({
          owner: ME.owner,
          threads: [],
          strays: [],
          away: [pulled.id],
          threadsOnMyTasks: new Set(),
        });

        await expect(threads.getById(pulled.id)).resolves.toBeNull();
        await expect(idsIn("member_comment")).resolves.toEqual([]);
      });

      it("reads no thread of another member while no organisation is attached", async () => {
        const pulled = await theirThread();

        await db.deleteFrom("comment_outbox_target").execute();

        await expect(threads.getById(pulled.id)).resolves.toBeNull();
        await expect(threads.findByTasks([TASK_ID])).resolves.toEqual([]);
      });
    });

    describe("which AI wrote a comment, in a row that arrives without it", () => {
      const ME = {
        orgId: AUTHOR.orgId,
        owner: "0190a3c2-7b1e-7c00-8000-0000000000a9",
      };

      describe.each([
        { whose: "mine", reader: AUTHOR.owner },
        { whose: "of a colleague", reader: ME.owner },
      ])("a comment $whose", ({ reader }) => {
        async function writtenWithOnce(
          change: Parameters<typeof copyOf>[1],
        ): Promise<string | null | undefined> {
          await outboxOpened();
          const thread = CommentThreadAggregate.open(
            opening({ writtenWith: "Claude" }),
          );
          await threads.applyRemote(pulledRows([thread], reader));
          await threads.applyRemote(
            pulledRows([copyOf(thread, change)], reader),
          );
          return firstCommentOf(await threads.getByIdOrThrow(thread.id))
            .writtenWith;
        }

        it("keeps what is known here while the words are the same", async () => {
          await expect(writtenWithOnce({})).resolves.toBe("Claude");
        });

        it("forgets it once the words are other ones", async () => {
          await expect(
            writtenWithOnce({ body: "Rewritten." }),
          ).resolves.toBeNull();
        });

        it("takes the one that arrives", async () => {
          await expect(
            writtenWithOnce({ body: "Rewritten.", writtenWith: "Codex" }),
          ).resolves.toBe("Codex");
        });
      });
    });

    describe("applying the rows pulled from the server", () => {
      function echoOfDeletion(
        thread: CommentThreadAggregate,
      ): PulledCommentThreads {
        const { thread: row, comments } = MAPPER.toPersistence(thread);
        const gone = {
          org_id: AUTHOR.orgId,
          owner: AUTHOR.owner,
          updated_at: REPLIED,
          deleted_at: REPLIED,
        };
        const deleted = MAPPER.toDomain({
          thread: {
            ...row,
            ...gone,
            path: "….md",
            anchor_json: ANCHOR.stringify({
              unit: "block",
              exact: "…",
              prefix: null,
              suffix: null,
            }),
          },
          comments: comments.map((comment) => ({
            ...comment,
            ...gone,
            body: "",
          })),
        });
        return {
          ...pulledRows([deleted], AUTHOR.owner),
          threadsOnMyTasks: new Set([thread.id]),
        };
      }

      it.each([
        ["Personal", { orgId: "personal", owner: "this-device" }],
        ["another organisation", { orgId: "contoso", owner: "contoso-member" }],
        [
          "another organisation, under the same member id",
          { orgId: "contoso", owner: AUTHOR.owner },
        ],
      ])(
        "leaves a thread and a comment of a task of mine now in %s as they are when the echo of their deletion is pulled",
        async (_place, author) => {
          const kept = CommentThreadAggregate.open(opening({ author }));
          await threads.save(kept);
          const before = await ownRows();

          await threads.applyRemote(echoOfDeletion(kept));

          await expect(ownRows()).resolves.toEqual(before);
        },
      );

      it("applies the deletion to a thread and a comment still in the organisation pulled", async () => {
        const kept = CommentThreadAggregate.open(opening());
        await threads.save(kept);

        await threads.applyRemote(echoOfDeletion(kept));

        await expect(ownRows()).resolves.toMatchObject({
          threads: [{ deleted_at: REPLIED }],
          comments: [{ deleted_at: REPLIED, body: "" }],
        });
      });

      it("inserts a thread and its comment, keeps the server's times, and neither fills the outbox nor announces", async () => {
        await outboxOpened();
        const seen = announced();
        const pulled = CommentThreadAggregate.open(opening());

        await threads.applyRemote(pulledRows([pulled], AUTHOR.owner));

        const found = await threads.getById(pulled.id);
        expect(found?.updatedAt).toEqual(OPENED);
        expect(found?.comments.map((comment) => comment.body)).toEqual([
          "Is this still true?",
        ]);
        await expect(entries()).resolves.toEqual([]);
        expect(seen).toEqual([]);
      });

      it("writes a newer version over the thread and the comment here", async () => {
        const local = CommentThreadAggregate.open(opening());
        await threads.save(local);
        const edited = firstCommentOf(local);
        edited.edit({
          body: "Settled elsewhere.",
          writtenWith: null,
          at: REPLIED,
        });
        const pulled = CommentThreadAggregate.open(opening({ id: local.id }));
        pulled.resolve(AUTHOR.owner, REPLIED);

        await threads.applyRemote(
          pulledRows([MAPPER.withComments(pulled, [edited])], AUTHOR.owner),
        );

        const found = await threads.getById(local.id);
        expect([found?.resolvedAt, found?.updatedAt]).toEqual([
          REPLIED,
          REPLIED,
        ]);
        expect(found?.comments.map((one) => one.body)).toEqual([
          "Settled elsewhere.",
        ]);
      });

      it("keeps the local version of a thread and a comment whose writes wait in the outbox", async () => {
        await outboxOpened();
        const local = CommentThreadAggregate.open(opening());
        await threads.save(local);
        const edited = firstCommentOf(local);
        edited.edit({
          body: "Settled elsewhere.",
          writtenWith: null,
          at: REPLIED,
        });
        const pulled = CommentThreadAggregate.open(opening({ id: local.id }));
        pulled.resolve(AUTHOR.owner, REPLIED);

        await threads.applyRemote(
          pulledRows([MAPPER.withComments(pulled, [edited])], AUTHOR.owner),
        );

        const found = await threads.getById(local.id);
        expect(found?.resolvedAt).toBeNull();
        expect(found?.comments.map((one) => one.body)).toEqual([
          "Is this still true?",
        ]);
      });

      it("leaves the echo of its own push alone", async () => {
        const local = CommentThreadAggregate.open(opening());
        await threads.save(local);
        await sql`create trigger refuse_thread_update before update on comment_thread begin select raise(abort, 'updated'); end`.execute(
          db,
        );
        await sql`create trigger refuse_comment_update before update on comment begin select raise(abort, 'updated'); end`.execute(
          db,
        );

        await expect(
          threads.applyRemote(pulledRows([local], AUTHOR.owner)),
        ).resolves.toBeUndefined();
      });
    });
  },
);

function pulledRows(
  threads: readonly CommentThreadAggregate[],
  owner: string,
): PulledCommentThreads {
  return { owner, threads, strays: [], away: [], threadsOnMyTasks: new Set() };
}

function firstCommentOf(thread: CommentThreadAggregate): CommentEntity {
  const [comment] = thread.comments;
  if (comment === undefined) {
    throw new Error("an opened thread has its first comment");
  }
  return comment;
}
