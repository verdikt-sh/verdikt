import { Module } from "@nestjs/common";
import type { TestingModule } from "@nestjs/testing";
import { CoreDatabaseModule } from "@repo/core/modules/database/database.module";
import { LaneWorktreeRepository } from "@repo/core/modules/worktree/database/lane-worktree/lane-worktree.repository";
import {
  LANE_WORKTREE_REPOSITORY,
  type LaneWorktreeRepositoryPort,
} from "@repo/core/modules/worktree/database/lane-worktree/lane-worktree.repository.port";
import {
  WORKTREE_DB,
  type WorktreeDb,
} from "@repo/core/modules/worktree/database/worktree.tables";
import { LaneWorktreeAggregate } from "@repo/core/modules/worktree/domain/lane-worktree/lane-worktree.aggregate";
import { createCoreTestingModule } from "@repo/core/test-utils/core-testing";
import {
  startDatabaseUnderTest,
  testDatabaseKind,
} from "@repo/core/test-utils/database-under-test";
import {
  FlowRunSeedModule,
  seedFlowRun,
} from "@repo/core/test-utils/script-testing";
import { sqliteMigrations } from "@repo/db/sqlite/sqlite.migrations";
import { sql } from "kysely";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

@Module({
  providers: [
    CoreDatabaseModule.provideTables(WORKTREE_DB),
    { provide: LANE_WORKTREE_REPOSITORY, useClass: LaneWorktreeRepository },
  ],
})
class LaneWorktreeFixtureModule {}

const STARTED = new Date("2026-12-21T10:00:00.123Z");
const DONE = new Date("2026-12-21T10:00:03.456Z");
const TASK = "0190a3c2-7b1e-7c00-8000-0000000000a1";
const OTHER_TASK = "0190a3c2-7b1e-7c00-8000-0000000000a2";

function lane(seq: number, taskId = TASK): LaneWorktreeAggregate {
  return LaneWorktreeAggregate.start({
    id: `lane-${taskId.slice(-1)}-${String(seq)}`,
    taskId,
    runId: `run-${taskId.slice(-1)}`,
    parentSeq: 0,
    seq,
    name: `parts-${String(seq)}`,
    path: `/work/fix.lanes/run-1/parts-${String(seq)}`,
    state: seq === 2 ? ["state.json"] : [],
    at: STARTED,
  });
}

describe.runIf(testDatabaseKind() === "sqlite")(
  "LaneWorktreeRepository, on SQLite only: the lane_worktree table exists in the host's database alone",
  () => {
    let module: TestingModule;
    let lanes: LaneWorktreeRepositoryPort;
    let db: WorktreeDb;

    beforeEach(async () => {
      const database = await startDatabaseUnderTest("sqlite");
      ({ module } = await createCoreTestingModule({
        dialect: database.dialect(),
        migrations: sqliteMigrations,
        imports: [LaneWorktreeFixtureModule, FlowRunSeedModule],
      }));
      lanes = module.get<symbol, LaneWorktreeRepositoryPort>(
        LANE_WORKTREE_REPOSITORY,
      );
      db = module.get<symbol, WorktreeDb>(WORKTREE_DB);
      for (const id of [TASK, OTHER_TASK]) {
        await sql`insert into task (id, org_id, owner, title, repo_name, position) values (${id}, 'org', 'owner', 'Split', 'shop', 1)`.execute(
          db,
        );
        await seedFlowRun(module, { runId: `run-${id.slice(-1)}`, taskId: id });
      }
    });

    afterEach(async () => {
      await module.close();
    });

    it("gives back a saved lane worktree, and writes its end over its start", async () => {
      const saved = lane(2);
      await lanes.save(saved);

      saved.fail("fatal: invalid reference", DONE);
      await lanes.save(saved);

      const found = await lanes.getById(saved.id);
      expect(found?.place()).toEqual(saved.place());
      expect([found?.status, found?.failure, found?.updatedAt]).toEqual([
        "failed",
        "fatal: invalid reference",
        DONE,
      ]);
      expect(found?.state).toEqual(["state.json"]);
      expect(found?.createdAt).toEqual(STARTED);
      await expect(lanes.getById("unknown")).resolves.toBeNull();
    });

    it("lists the lane worktrees of several tasks at once, and none for no task", async () => {
      await lanes.save([lane(3), lane(2, OTHER_TASK)]);

      expect(
        (await lanes.ofTasks([TASK, OTHER_TASK])).map(({ taskId, seq }) => [
          taskId,
          seq,
        ]),
      ).toEqual(
        expect.arrayContaining([
          [TASK, 3],
          [OTHER_TASK, 2],
        ]),
      );
      await expect(lanes.ofTasks([])).resolves.toEqual([]);
    });

    it("lists the lane worktrees of a task by run and step, and deletes one", async () => {
      await lanes.save([lane(3), lane(2), lane(2, OTHER_TASK)]);

      expect((await lanes.ofTask(TASK)).map((found) => found.seq)).toEqual([
        2, 3,
      ]);
      expect(await lanes.findAll()).toHaveLength(3);
      await expect(lanes.delete(lane(2))).resolves.toBe(true);
      await expect(lanes.delete(lane(2))).resolves.toBe(false);
    });

    it("lists the lane worktrees of many tasks, however long the list is", async () => {
      await lanes.save([lane(3), lane(2), lane(2, OTHER_TASK)]);
      const unknown = Array.from(
        { length: 40_000 },
        (_, index) => `unknown-${String(index)}`,
      );

      const found = await lanes.ofTasks([OTHER_TASK, ...unknown, TASK, TASK]);

      expect(
        found.filter(({ taskId }) => taskId === TASK).map(({ seq }) => seq),
      ).toEqual([2, 3]);
      expect(found).toHaveLength(3);
      await expect(lanes.ofTasks([])).resolves.toEqual([]);
    });
  },
);
