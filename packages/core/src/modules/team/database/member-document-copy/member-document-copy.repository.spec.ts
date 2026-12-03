import { Module } from "@nestjs/common";
import type { TestingModule } from "@nestjs/testing";
import { CoreDatabaseModule } from "@repo/core/modules/database/database.module";
import { MemberDocumentCopyRepository } from "@repo/core/modules/team/database/member-document-copy/member-document-copy.repository";
import {
  MEMBER_DOCUMENT_COPY_REPOSITORY,
  type MemberDocumentCopyRepositoryPort,
} from "@repo/core/modules/team/database/member-document-copy/member-document-copy.repository.port";
import {
  TEAM_DB,
  type TeamDb,
} from "@repo/core/modules/team/database/team.tables";
import { MemberDocumentCopyAggregate } from "@repo/core/modules/team/domain/member-document-copy/member-document-copy.aggregate";
import { createCoreTestingModule } from "@repo/core/test-utils/core-testing";
import {
  startDatabaseUnderTest,
  testDatabaseKind,
} from "@repo/core/test-utils/database-under-test";
import { sqliteMigrations } from "@repo/db/sqlite/sqlite.migrations";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

@Module({
  providers: [
    CoreDatabaseModule.provideTables(TEAM_DB),
    {
      provide: MEMBER_DOCUMENT_COPY_REPOSITORY,
      useClass: MemberDocumentCopyRepository,
    },
  ],
})
class MemberDocumentCopyFixtureModule {}

const ORG = "0193f5a0-7c1e-7a00-8000-000000000001";

const OTHER_ORG = "0193f5a0-7c1e-7a00-8000-000000000002";

const AT = new Date("2026-11-20T10:00:00.123Z");

function taskIdOf(index: number): string {
  return `0193f5a0-7c1e-7a00-8000-${String(index).padStart(12, "0")}`;
}

function copyOf(
  index: number,
  { path = "plan.md", contentHash = "a".repeat(64), orgId = ORG } = {},
): MemberDocumentCopyAggregate {
  return MemberDocumentCopyAggregate.keep({
    orgId,
    taskId: taskIdOf(index),
    path,
    contentHash,
    at: AT,
  });
}

function shown(copy: MemberDocumentCopyAggregate) {
  return {
    id: copy.id,
    orgId: copy.orgId,
    taskId: copy.taskId,
    path: copy.path,
    contentHash: copy.contentHash,
    copiedAt: copy.updatedAt,
  };
}

describe.runIf(testDatabaseKind() === "sqlite")(
  "MemberDocumentCopyRepository, on SQLite only: the copies stay on this device",
  () => {
    let module: TestingModule;
    let copies: MemberDocumentCopyRepositoryPort;
    let db: TeamDb;

    beforeEach(async () => {
      const database = await startDatabaseUnderTest("sqlite");
      ({ module } = await createCoreTestingModule({
        dialect: database.dialect(),
        migrations: sqliteMigrations,
        imports: [MemberDocumentCopyFixtureModule],
      }));
      copies = module.get<symbol, MemberDocumentCopyRepositoryPort>(
        MEMBER_DOCUMENT_COPY_REPOSITORY,
      );
      db = module.get<symbol, TeamDb>(TEAM_DB);
    });

    afterEach(async () => {
      await module.close();
    });

    async function mirror(
      index: number,
      { archived = false, orgId = ORG } = {},
    ): Promise<void> {
      await db
        .insertInto("member_task")
        .values({
          id: taskIdOf(index),
          org_id: orgId,
          owner: "member-grace",
          title: `Their task ${String(index)}`,
          repo_name: "verdikt",
          branch: null,
          state: "on",
          archived_at: archived ? AT : null,
          created_at: AT,
          updated_at: AT,
        })
        .execute();
    }

    async function hold(index: number, path: string): Promise<void> {
      await db
        .insertInto("member_document")
        .values({
          id: `0193f5a0-7c1e-7d00-8000-${String(index).padStart(12, "0")}`,
          org_id: ORG,
          owner: "member-grace",
          task_id: taskIdOf(index),
          path,
          content_hash: "a".repeat(64),
          size: 12,
          created_at: AT,
          updated_at: AT,
        })
        .execute();
    }

    it("gives back a saved copy by its task and path, and by its id", async () => {
      const saved = copyOf(1);

      await copies.save(saved);

      const found = await copies.getById(saved.id);
      expect(found === null ? null : shown(found)).toEqual(shown(saved));
      expect((await copies.findByTask(taskIdOf(1))).map(shown)).toEqual([
        shown(saved),
      ]);
      await expect(copies.getById("not-a-key")).resolves.toBeNull();
      await expect(copies.findByTask(taskIdOf(2))).resolves.toEqual([]);
    });

    it("replaces the copy of a path with the content written last", async () => {
      await copies.save(copyOf(1, { contentHash: "a".repeat(64) }));

      await copies.save(copyOf(1, { contentHash: "b".repeat(64) }));

      const all = await copies.findAll();
      expect(all.map(({ contentHash }) => contentHash)).toEqual([
        "b".repeat(64),
      ]);
    });

    it("finds stale the copies of an archived task, a deleted task and a task gone from the mirror, not of a live one", async () => {
      await mirror(1);
      await mirror(2, { archived: true });
      await mirror(4, { orgId: OTHER_ORG });
      await copies.save([
        copyOf(1),
        copyOf(1, { path: "repo/notes.md" }),
        copyOf(2),
        copyOf(3),
        copyOf(4),
      ]);

      const stale = await copies.findStale();

      expect(stale.map(({ taskId, path }) => [taskId, path])).toEqual([
        [taskIdOf(2), "plan.md"],
        [taskIdOf(3), "plan.md"],
        [taskIdOf(4), "plan.md"],
      ]);
    });

    it("finds dropped the copies of a live task whose path the task no longer holds", async () => {
      await mirror(1);
      await mirror(2, { archived: true });
      await hold(1, "plan.md");
      await copies.save([
        copyOf(1),
        copyOf(1, { path: "repo/notes.md" }),
        copyOf(2),
        copyOf(3),
      ]);

      const dropped = await copies.findDropped();

      expect(dropped.map(({ taskId, path }) => [taskId, path])).toEqual([
        [taskIdOf(1), "repo/notes.md"],
      ]);
    });

    it("removes every copy of one task and leaves the others", async () => {
      await copies.save([
        copyOf(1),
        copyOf(1, { path: "repo/notes.md" }),
        copyOf(2),
      ]);

      await copies.removeByTask(taskIdOf(1));

      expect((await copies.findAll()).map(({ taskId }) => taskId)).toEqual([
        taskIdOf(2),
      ]);
    });

    it("deletes one copy, and says when there was none", async () => {
      const saved = copyOf(1);
      await copies.save(saved);

      await expect(copies.delete(saved)).resolves.toBe(true);
      await expect(copies.delete(saved)).resolves.toBe(false);
    });
  },
);
