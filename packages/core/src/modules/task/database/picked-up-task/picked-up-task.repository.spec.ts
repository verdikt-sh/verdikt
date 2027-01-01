import { Module } from "@nestjs/common";
import type { TestingModule } from "@nestjs/testing";
import { CoreDatabaseModule } from "@repo/core/modules/database/database.module";
import { PickedUpTaskRepository } from "@repo/core/modules/task/database/picked-up-task/picked-up-task.repository";
import {
  PICKED_UP_TASK_REPOSITORY,
  type PickedUpTaskRepositoryPort,
} from "@repo/core/modules/task/database/picked-up-task/picked-up-task.repository.port";
import {
  TASK_DB,
  type TaskDb,
} from "@repo/core/modules/task/database/task.tables";
import { PickedUpTaskAggregate } from "@repo/core/modules/task/domain/picked-up-task/picked-up-task.aggregate";
import { createCoreTestingModule } from "@repo/core/test-utils/core-testing";
import {
  startDatabaseUnderTest,
  testDatabaseKind,
} from "@repo/core/test-utils/database-under-test";
import { sqliteMigrations } from "@repo/db/sqlite/sqlite.migrations";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

const AGAIN = new Date("2026-11-22T10:00:00.000Z");

@Module({
  providers: [
    CoreDatabaseModule.provideTables(TASK_DB),
    { provide: PICKED_UP_TASK_REPOSITORY, useClass: PickedUpTaskRepository },
  ],
})
class PickedUpTaskFixtureModule {}

function pickedUp(index: number, at: string): PickedUpTaskAggregate {
  return PickedUpTaskAggregate.pickUp({
    taskId: `0193f5a0-7c1e-7a00-8000-00000000000${String(index)}`,
    orgId: "org-1",
    memberId: "member-grace",
    memberName: "Grace",
    title: `Their task ${String(index)}`,
    repoName: "platform",
    taskFolder: null,
    memberTaskState: "on",
    at: new Date(at),
  });
}

function shown(task: PickedUpTaskAggregate | null) {
  return task === null
    ? null
    : {
        taskId: task.taskId,
        orgId: task.orgId,
        memberId: task.memberId,
        memberName: task.memberName,
        title: task.title,
        repoName: task.repoName,
        taskFolder: task.taskFolder,
        memberTaskState: task.memberTaskState,
        state: task.state,
        updatedAt: task.updatedAt,
        putDownAt: task.putDownAt,
        createdAt: task.createdAt,
      };
}

describe.runIf(testDatabaseKind() === "sqlite")(
  "PickedUpTaskRepository, on SQLite only: the tasks picked up stay on this device",
  () => {
    let module: TestingModule;
    let tasks: PickedUpTaskRepositoryPort;
    let db: TaskDb;

    beforeEach(async () => {
      const database = await startDatabaseUnderTest("sqlite");
      ({ module } = await createCoreTestingModule({
        dialect: database.dialect(),
        migrations: sqliteMigrations,
        imports: [PickedUpTaskFixtureModule],
      }));
      tasks = module.get<symbol, PickedUpTaskRepositoryPort>(
        PICKED_UP_TASK_REPOSITORY,
      );
      db = module.get<symbol, TaskDb>(TASK_DB);
    });

    afterEach(async () => {
      await module.close();
    });

    it("gives back a task picked up by the id its member gave it, with a new title kept", async () => {
      const saved = pickedUp(1, "2026-11-20T10:00:00.123Z");

      await tasks.save(saved);
      saved.retitle("Fix the sign-in");
      await tasks.save(saved);

      expect(shown(await tasks.getById(saved.taskId))).toEqual(shown(saved));
      await expect(tasks.getById("unknown")).resolves.toBeNull();
    });

    it("keeps the task folder of its member and when it was put down, and clears it when picked up again", async () => {
      const saved = pickedUp(1, "2026-11-20T10:00:00.000Z");
      saved.followFolder("ship-the-sync");
      saved.followMemberTask("archived", new Date("2026-11-21T09:00:00.000Z"));
      saved.putDown(new Date("2026-11-21T10:00:00.456Z"));
      await tasks.save(saved);

      const put = await tasks.getById(saved.taskId);
      expect(shown(put)).toMatchObject({
        taskFolder: "ship-the-sync",
        memberTaskState: "archived",
        putDownAt: new Date("2026-11-21T10:00:00.456Z"),
      });

      put?.pickUpAgain({
        title: "Their task 1",
        memberName: "Grace",
        taskFolder: null,
        memberTaskState: "off",
        at: AGAIN,
      });
      await tasks.save(put ?? saved);
      expect(shown(await tasks.getById(saved.taskId))).toMatchObject({
        taskFolder: "ship-the-sync",
        memberTaskState: "off",
        putDownAt: null,
        updatedAt: AGAIN,
      });
    });

    it("keeps the state the task was turned to, and reads a state it does not know as on", async () => {
      const saved = pickedUp(1, "2026-11-20T10:00:00.000Z");
      await tasks.save(saved);
      saved.turn("off", new Date("2026-11-21T10:00:00.000Z"));
      await tasks.save(saved);

      await expect(tasks.getById(saved.taskId)).resolves.toMatchObject({
        state: "off",
      });

      await db
        .updateTable("picked_up_task")
        .set({ state: "paused" })
        .where("task_id", "=", saved.taskId)
        .execute();
      await expect(tasks.getById(saved.taskId)).resolves.toMatchObject({
        state: "on",
      });
    });

    it("turns off the tasks of a list that are on, and says which", async () => {
      const [first, second, third] = [1, 2, 3].map((index) =>
        pickedUp(index, "2026-11-20T10:00:00.000Z"),
      ) as [
        PickedUpTaskAggregate,
        PickedUpTaskAggregate,
        PickedUpTaskAggregate,
      ];
      second.turn("off", new Date("2026-11-21T10:00:00.000Z"));
      await tasks.save([first, second, third]);

      await expect(
        tasks.turnTogether([first.taskId, second.taskId], {
          state: "off",
          at: AGAIN,
        }),
      ).resolves.toMatchObject([
        { taskId: first.taskId, state: "off", updatedAt: AGAIN },
      ]);

      const all = await tasks.findAll();
      expect(all.map(({ state }) => state)).toEqual(["off", "off", "on"]);
    });

    it("finds the picked up tasks among some ids", async () => {
      const saved = pickedUp(1, "2026-11-20T10:00:00.000Z");
      await tasks.save([saved, pickedUp(2, "2026-11-21T10:00:00.000Z")]);

      const found = await tasks.findByIds([saved.taskId, "unknown"]);

      expect(found.map(shown)).toEqual([shown(saved)]);
      await expect(tasks.findByIds([])).resolves.toEqual([]);
    });

    it("lists the tasks picked up from the oldest", async () => {
      await tasks.save([
        pickedUp(2, "2026-11-21T10:00:00.000Z"),
        pickedUp(1, "2026-11-20T10:00:00.000Z"),
      ]);

      const all = await tasks.findAll();

      expect(all.map(({ taskId }) => taskId)).toEqual([
        "0193f5a0-7c1e-7a00-8000-000000000001",
        "0193f5a0-7c1e-7a00-8000-000000000002",
      ]);
    });

    it("puts a task down, and says when it was not picked up", async () => {
      const saved = pickedUp(1, "2026-11-20T10:00:00.000Z");
      await tasks.save(saved);

      await expect(tasks.delete(saved)).resolves.toBe(true);
      await expect(tasks.delete(saved)).resolves.toBe(false);
      await expect(tasks.findAll()).resolves.toEqual([]);
    });
  },
);
