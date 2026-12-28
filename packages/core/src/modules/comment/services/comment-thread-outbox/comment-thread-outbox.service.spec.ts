import { Module } from "@nestjs/common";
import { CqrsModule } from "@nestjs/cqrs";
import type { TestingModule } from "@nestjs/testing";
import { CommentThreadRepository } from "@repo/core/modules/comment/database/comment-thread/comment-thread.repository";
import {
  COMMENT_THREAD_REPOSITORY,
  type CommentThreadRepositoryPort,
} from "@repo/core/modules/comment/database/comment-thread/comment-thread.repository.port";
import {
  COMMENT_DB,
  type CommentDb,
} from "@repo/core/modules/comment/database/comment.tables";
import { CommentThreadAggregate } from "@repo/core/modules/comment/domain/comment-thread/comment-thread.aggregate";
import { CommentOutboxQueueService } from "@repo/core/modules/comment/services/comment-outbox-queue/comment-outbox-queue.service";
import { CommentOutboxService } from "@repo/core/modules/comment/services/comment-outbox/comment-outbox.service";
import { CommentThreadOutboxService } from "@repo/core/modules/comment/services/comment-thread-outbox/comment-thread-outbox.service";
import { CoreDatabaseModule } from "@repo/core/modules/database/database.module";
import { CorePreferenceModule } from "@repo/core/modules/preference/preference.module";
import { createCoreTestingModule } from "@repo/core/test-utils/core-testing";
import { startDatabaseUnderTest } from "@repo/core/test-utils/database-under-test";
import { sqliteMigrations } from "@repo/db/sqlite/sqlite.migrations";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

@Module({
  imports: [CorePreferenceModule],
  providers: [
    CoreDatabaseModule.provideTables(COMMENT_DB),
    { provide: COMMENT_THREAD_REPOSITORY, useClass: CommentThreadRepository },
    CommentOutboxQueueService,
    CommentThreadOutboxService,
    CommentOutboxService,
  ],
})
class CommentOutboxFixtureModule {}

const OPENED = new Date("2026-11-14T10:00:00.123Z");
const LOCAL = {
  orgId: "0190a3c2-7b1e-7c00-8000-0000000000a1",
  owner: "0190a3c2-7b1e-7c00-8000-0000000000a2",
};
const ORGANISATION = {
  orgId: "0193f5a0-7c1e-7a00-8000-000000000001",
  owner: "0193f5a0-7c1e-7a00-8000-000000000002",
};

let ids = 0;

function nextId(): string {
  ids += 1;
  return `0190a3c2-7b1e-7c00-8000-${ids.toString(16).padStart(12, "0")}`;
}

function opened(author = LOCAL, at = OPENED): CommentThreadAggregate {
  return CommentThreadAggregate.open({
    writtenWith: null,
    id: nextId(),
    taskId: "0190a3c2-7b1e-7c00-8000-0000000000c1",
    path: "docs/plan.md",
    anchor: { unit: "block", exact: "the plan", prefix: null, suffix: null },
    comment: { id: nextId(), body: "Is this still true?" },
    author,
    at,
  });
}

function later(minutes: number): Date {
  return new Date(OPENED.getTime() + minutes * 60_000);
}

function firstComment(thread: CommentThreadAggregate): string {
  const [comment] = thread.comments;
  if (comment === undefined) {
    throw new Error("an opened thread has its first comment");
  }
  return comment.id;
}

describe("CommentThreadOutboxService", () => {
  let module: TestingModule;
  let outbox: CommentThreadOutboxService;
  let comments: CommentOutboxService;
  let threads: CommentThreadRepositoryPort;
  let db: CommentDb;

  beforeEach(async () => {
    const database = await startDatabaseUnderTest("sqlite");
    ({ module } = await createCoreTestingModule({
      dialect: database.dialect(),
      migrations: sqliteMigrations,
      imports: [CqrsModule.forRoot(), CommentOutboxFixtureModule],
    }));
    outbox = module.get(CommentThreadOutboxService);
    comments = module.get(CommentOutboxService);
    threads = module.get<symbol, CommentThreadRepositoryPort>(
      COMMENT_THREAD_REPOSITORY,
    );
    db = module.get<symbol, CommentDb>(COMMENT_DB);
  });

  afterEach(async () => {
    await module.close();
  });

  async function targets(): Promise<string[]> {
    const rows = await db
      .selectFrom("comment_outbox_target")
      .select("org_id")
      .execute();
    return rows.map((row) => row.org_id);
  }

  it("opens the outbox of each organisation beside the others, twice without harm, and closes one alone", async () => {
    await outbox.open(ORGANISATION.orgId);
    await outbox.open(ORGANISATION.orgId);
    await outbox.open(LOCAL.orgId);
    expect((await targets()).toSorted()).toEqual(
      [ORGANISATION.orgId, LOCAL.orgId].toSorted(),
    );

    await outbox.close(ORGANISATION.orgId);

    await expect(targets()).resolves.toEqual([LOCAL.orgId]);
  });

  describe("first upload and outbox", () => {
    const SCOPE = { ...ORGANISATION, since: null };

    it("pages the organisation's threads by their last change, then by id, as the server takes them", async () => {
      const second = opened(ORGANISATION, later(2));
      const first = opened(ORGANISATION, later(1));
      first.resolve(ORGANISATION.owner, later(1));
      await threads.save([second, first, opened(LOCAL, later(3))]);

      const page = await outbox.uploadPage({ ...SCOPE, after: null, limit: 1 });

      expect(page).toEqual([
        {
          id: first.id,
          visibility: "organization",
          createdAt: later(1).toISOString(),
          updatedAt: later(1).toISOString(),
          deletedAt: null,
          taskId: "0190a3c2-7b1e-7c00-8000-0000000000c1",
          path: "docs/plan.md",
          anchor: {
            unit: "block",
            exact: "the plan",
            prefix: null,
            suffix: null,
          },
          resolvedAt: later(1).toISOString(),
          resolvedBy: ORGANISATION.owner,
        },
      ]);
      await expect(
        outbox.uploadPage({
          ...SCOPE,
          after: { updatedAt: later(1), id: first.id },
          limit: 10,
        }),
      ).resolves.toMatchObject([{ id: second.id }]);
    });

    it("leaves out a deleted thread on a first upload, and sends it when the Mac comes back to the organisation after it", async () => {
      const gone = opened(ORGANISATION, later(1));
      gone.deleteComment({
        commentId: firstComment(gone),
        by: ORGANISATION.owner,
        at: later(5),
      });
      await threads.save([gone, opened(ORGANISATION, later(1))]);

      await expect(outbox.uploadCount(SCOPE)).resolves.toBe(1);

      const since = { ...ORGANISATION, since: later(4) };
      await expect(
        outbox.uploadPage({ ...since, after: null, limit: 10 }),
      ).resolves.toMatchObject([
        { id: gone.id, deletedAt: later(5).toISOString() },
      ]);
    });

    it("queues a thread apart from its comments, at the revision it reached", async () => {
      await outbox.open(ORGANISATION.orgId);
      const thread = opened(ORGANISATION, later(1));
      await threads.save(thread);
      const stored = await threads.getByIdOrThrow(thread.id);
      stored.resolve(ORGANISATION.owner, later(2));
      await threads.save(stored);

      await expect(outbox.outboxPage(ORGANISATION, 10)).resolves.toMatchObject([
        { args: { id: thread.id }, revision: 2 },
      ]);
      await outbox.acknowledge(ORGANISATION, [
        { id: firstComment(thread), revision: 1 },
      ]);
      await outbox.drop(ORGANISATION, [firstComment(thread)]);
      await expect(comments.waiting(ORGANISATION)).resolves.toBe(1);

      await outbox.drop(ORGANISATION, [thread.id]);

      await expect(outbox.waiting(ORGANISATION)).resolves.toBe(0);
      await expect(comments.waiting(ORGANISATION)).resolves.toBe(1);
    });
  });
});
