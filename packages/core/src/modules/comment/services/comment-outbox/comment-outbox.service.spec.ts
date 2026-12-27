import { Module } from "@nestjs/common";
import { CqrsModule } from "@nestjs/cqrs";
import type { TestingModule } from "@nestjs/testing";
import { CommentThreadRepository } from "@repo/core/modules/comment/database/comment-thread/comment-thread.repository";
import {
  COMMENT_THREAD_REPOSITORY,
  type CommentThreadRepositoryPort,
} from "@repo/core/modules/comment/database/comment-thread/comment-thread.repository.port";
import { COMMENT_DB } from "@repo/core/modules/comment/database/comment.tables";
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

describe("CommentOutboxService", () => {
  let module: TestingModule;
  let outbox: CommentOutboxService;
  let threadOutbox: CommentThreadOutboxService;
  let threads: CommentThreadRepositoryPort;

  beforeEach(async () => {
    const database = await startDatabaseUnderTest("sqlite");
    ({ module } = await createCoreTestingModule({
      dialect: database.dialect(),
      migrations: sqliteMigrations,
      imports: [CqrsModule.forRoot(), CommentOutboxFixtureModule],
    }));
    outbox = module.get(CommentOutboxService);
    threadOutbox = module.get(CommentThreadOutboxService);
    threads = module.get<symbol, CommentThreadRepositoryPort>(
      COMMENT_THREAD_REPOSITORY,
    );
  });

  afterEach(async () => {
    await module.close();
  });

  describe("first upload and outbox", () => {
    const SCOPE = { ...ORGANISATION, since: null };

    it("pages the comments with their thread and their body", async () => {
      const thread = opened(ORGANISATION, later(1));
      thread.reply({
        writtenWith: null,
        id: nextId(),
        body: "Yes, still.",
        author: ORGANISATION,
        at: later(2),
      });
      await threads.save(thread);

      await expect(
        outbox.uploadPage({ ...SCOPE, after: null, limit: 10 }),
      ).resolves.toEqual(
        thread.comments.map((comment, index) => ({
          id: comment.id,
          visibility: "organization",
          createdAt: later(index + 1).toISOString(),
          updatedAt: later(index + 1).toISOString(),
          deletedAt: null,
          threadId: thread.id,
          body: comment.body,
          writtenWith: null,
          editedAt: null,
        })),
      );
    });

    it("leaves out a deleted comment and the comments of a deleted thread on a first upload, and sends them when the Mac comes back to the organisation after it", async () => {
      const gone = opened(ORGANISATION, later(1));
      gone.deleteComment({
        commentId: firstComment(gone),
        by: ORGANISATION.owner,
        at: later(5),
      });
      const kept = opened(ORGANISATION, later(1));
      const replyId = nextId();
      kept.reply({
        writtenWith: null,
        id: replyId,
        body: "Typo.",
        author: ORGANISATION,
        at: later(2),
      });
      kept.deleteComment({
        commentId: replyId,
        by: ORGANISATION.owner,
        at: later(6),
      });
      await threads.save([gone, kept]);

      await expect(outbox.uploadCount(SCOPE)).resolves.toBe(1);
      await expect(
        outbox.uploadPage({ ...SCOPE, after: null, limit: 10 }),
      ).resolves.toMatchObject([{ id: firstComment(kept) }]);

      const since = { ...ORGANISATION, since: later(4) };
      await expect(
        outbox.uploadPage({ ...since, after: null, limit: 10 }),
      ).resolves.toMatchObject([
        { id: firstComment(gone) },
        { id: replyId, deletedAt: later(6).toISOString() },
      ]);
      await expect(outbox.uploadCount(since)).resolves.toBe(2);
    });

    it("queues a comment apart from its thread", async () => {
      await outbox.open(ORGANISATION.orgId);
      const thread = opened(ORGANISATION, later(1));
      await threads.save(thread);

      await expect(outbox.outboxPage(ORGANISATION, 10)).resolves.toMatchObject([
        {
          args: { id: firstComment(thread), threadId: thread.id },
          revision: 1,
        },
      ]);
      await outbox.drop(ORGANISATION, [thread.id]);
      await expect(threadOutbox.waiting(ORGANISATION)).resolves.toBe(1);

      await outbox.acknowledge(ORGANISATION, [
        { id: firstComment(thread), revision: 1 },
      ]);

      await expect(outbox.waiting(ORGANISATION)).resolves.toBe(0);
      await expect(threadOutbox.waiting(ORGANISATION)).resolves.toBe(1);
    });
  });
});
