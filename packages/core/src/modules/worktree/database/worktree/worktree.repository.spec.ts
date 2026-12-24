import { Module } from "@nestjs/common";
import type { TestingModule } from "@nestjs/testing";
import { CoreDatabaseModule } from "@repo/core/modules/database/database.module";
import {
  WORKTREE_DB,
  type WorktreeDb,
} from "@repo/core/modules/worktree/database/worktree.tables";
import { WorktreeRepository } from "@repo/core/modules/worktree/database/worktree/worktree.repository";
import {
  WORKTREE_REPOSITORY,
  type WorktreeRepositoryPort,
} from "@repo/core/modules/worktree/database/worktree/worktree.repository.port";
import { WorktreeAggregate } from "@repo/core/modules/worktree/domain/worktree/worktree.aggregate";
import { createCoreTestingModule } from "@repo/core/test-utils/core-testing";
import {
  startDatabaseUnderTest,
  testDatabaseKind,
} from "@repo/core/test-utils/database-under-test";
import { sqliteMigrations } from "@repo/db/sqlite/sqlite.migrations";
import { sql } from "kysely";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

@Module({
  providers: [
    CoreDatabaseModule.provideTables(WORKTREE_DB),
    { provide: WORKTREE_REPOSITORY, useClass: WorktreeRepository },
  ],
})
class WorktreeFixtureModule {}

const STARTED = new Date("2026-11-14T10:00:00.123Z");
const DONE = new Date("2026-11-14T10:00:03.456Z");
const REPO_ID = "0190a3c2-7b1e-7c00-8000-0000000000aa";

function worktree(index: number): WorktreeAggregate {
  return WorktreeAggregate.start({
    taskId: `0190a3c2-7b1e-7c00-8000-00000000000${String(index)}`,
    repoId: REPO_ID,
    path: `/home/me/Verdikt/worktrees/platform/fix-${String(index)}`,
    branch: `ada/fix-${String(index)}`,
    at: STARTED,
  });
}

describe.runIf(testDatabaseKind() === "sqlite")(
  "WorktreeRepository, on SQLite only: the worktree table exists in the host's database alone",
  () => {
    let module: TestingModule;
    let worktrees: WorktreeRepositoryPort;
    let db: WorktreeDb;

    beforeEach(async () => {
      const database = await startDatabaseUnderTest("sqlite");
      ({ module } = await createCoreTestingModule({
        dialect: database.dialect(),
        migrations: sqliteMigrations,
        imports: [WorktreeFixtureModule],
      }));
      worktrees = module.get<symbol, WorktreeRepositoryPort>(
        WORKTREE_REPOSITORY,
      );
      db = module.get<symbol, WorktreeDb>(WORKTREE_DB);
      await sql`insert into repo (id, root, name, created_at, updated_at) values (${REPO_ID}, '/code/platform', 'platform', '2026-11-14T10:00:00.000Z', '2026-11-14T10:00:00.000Z')`.execute(
        db,
      );
    });

    afterEach(async () => {
      await module.close();
    });

    it("keeps the commit of a detached HEAD, and forgets it when told to", async () => {
      const saved = worktree(1);
      await worktrees.save(saved);
      saved.leavesOn({ branch: null, head: "c1" }, DONE);
      await worktrees.save(saved);

      const found = await worktrees.getById(saved.taskId);
      expect(found?.detachedCommit).toBe("c1");

      saved.comesBack(DONE);
      await worktrees.save(saved);
      const back = await worktrees.getById(saved.taskId);
      expect(back?.detachedCommit).toBeNull();
    });

    it("gives back a saved worktree with its dates", async () => {
      const saved = worktree(1);
      await worktrees.save(saved);

      const found = await worktrees.getById(saved.taskId);

      expect(found?.path).toBe(saved.path);
      expect(found?.branch).toBe("ada/fix-1");
      expect(found?.status).toBe("creating");
      expect(found?.createdAt).toEqual(STARTED);
      await expect(worktrees.getById("unknown")).resolves.toBeNull();
    });

    it("keeps the checkout worktrees of several tasks on one repo's folder", async () => {
      const checkouts = [1, 2].map((index) =>
        WorktreeAggregate.onCheckout({
          taskId: worktree(index).taskId,
          repoId: REPO_ID,
          path: "/code/platform",
          branch: "main",
          at: STARTED,
        }),
      );
      for (const checkout of checkouts) {
        await worktrees.save(checkout);
      }

      expect(
        (await worktrees.findAll()).map(({ taskId, kind, path }) => ({
          taskId,
          kind,
          path,
        })),
      ).toEqual(
        checkouts.map(({ taskId }) => ({
          taskId,
          kind: "checkout",
          path: "/code/platform",
        })),
      );
    });

    it("reads a checkout worktree stored with its folder alone", async () => {
      const { taskId } = worktree(1);
      await sql`insert into worktree (task_id, repo_id, path, branch, status, kind, created_at, updated_at) values (${taskId}, ${REPO_ID}, '/code/platform', 'main', 'ready', 'checkout', '2026-11-14T10:00:00.000Z', '2026-11-14T10:00:00.000Z')`.execute(
        db,
      );

      expect((await worktrees.getById(taskId))?.path).toBe("/code/platform");
    });

    it("writes the end of a worktree over its start", async () => {
      const saved = worktree(1);
      await worktrees.save(saved);

      saved.fail("path-taken", DONE);
      await worktrees.save(saved);

      const found = await worktrees.getById(saved.taskId);
      expect(found?.status).toBe("failed");
      expect(found?.failure).toBe("path-taken");
      expect(found?.updatedAt).toEqual(DONE);
    });

    it("writes a worktree started again for the same task over the one that failed", async () => {
      const failed = worktree(1);
      failed.fail("timed-out", DONE);
      await worktrees.save(failed);
      const again = WorktreeAggregate.start({
        taskId: failed.taskId,
        repoId: REPO_ID,
        path: "/home/me/Verdikt/worktrees/platform/fix-1-2",
        branch: "ada/fix-1-2",
        at: DONE,
      });

      await worktrees.save(again);

      await expect(worktrees.getById(failed.taskId)).resolves.toMatchObject({
        path: again.path,
        branch: "ada/fix-1-2",
        status: "creating",
        failure: null,
      });
    });

    it("lists every worktree, and those still being made", async () => {
      const ready = worktree(1);
      ready.ready(DONE);
      await worktrees.save([ready, worktree(2)]);

      expect((await worktrees.findAll()).map((found) => found.taskId)).toEqual([
        ready.taskId,
        worktree(2).taskId,
      ]);
      expect(
        (await worktrees.findCreating()).map((found) => found.taskId),
      ).toEqual([worktree(2).taskId]);
    });

    it("finds the worktrees of a list of tasks, those they have, however long the list is", async () => {
      await worktrees.save([worktree(1), worktree(2), worktree(3)]);

      const found = await worktrees.findByIds([
        worktree(3).taskId,
        ...Array.from({ length: 40_000 }, (_, index) =>
          worktree(index + 10),
        ).map(({ taskId }) => taskId),
        worktree(1).taskId,
      ]);

      expect(new Set(found.map(({ taskId }) => taskId))).toEqual(
        new Set([worktree(1).taskId, worktree(3).taskId]),
      );
      await expect(worktrees.findByIds([])).resolves.toEqual([]);
    });

    it("reads a failure it does not know as unknown", async () => {
      await worktrees.save(worktree(1));
      await db
        .updateTable("worktree")
        .set({ status: "failed", failure: "from-the-future" })
        .execute();

      await expect(
        worktrees.getById(worktree(1).taskId),
      ).resolves.toHaveProperty("failure", "unknown");
    });

    it("refuses a second worktree on the same path, a status it does not know and a repo it does not have", async () => {
      await worktrees.save(worktree(1));
      const twin = WorktreeAggregate.start({
        taskId: "0190a3c2-7b1e-7c00-8000-000000000009",
        repoId: REPO_ID,
        path: worktree(1).path,
        branch: "ada/other",
        at: STARTED,
      });
      const elsewhere = WorktreeAggregate.start({
        taskId: "0190a3c2-7b1e-7c00-8000-000000000008",
        repoId: "0190a3c2-7b1e-7c00-8000-0000000000bb",
        path: "/elsewhere",
        branch: "ada/elsewhere",
        at: STARTED,
      });

      await expect(worktrees.save(twin)).rejects.toThrow(/UNIQUE/);
      await expect(worktrees.save(elsewhere)).rejects.toThrow(/FOREIGN KEY/);
      await expect(
        db
          .updateTable("worktree")
          .set({ status: "lost" as never })
          .execute(),
      ).rejects.toThrow(/CHECK/);
    });

    it("deletes a worktree", async () => {
      await worktrees.save(worktree(1));

      await expect(worktrees.delete(worktree(1))).resolves.toBe(true);
      await expect(worktrees.delete(worktree(1))).resolves.toBe(false);
    });
  },
);
