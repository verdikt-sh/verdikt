import { Module } from "@nestjs/common";
import { CqrsModule, EventBus, ofType } from "@nestjs/cqrs";
import type { TestingModule } from "@nestjs/testing";
import { CoreDatabaseModule } from "@repo/core/modules/database/database.module";
import {
  TASK_DB,
  type TaskDb,
} from "@repo/core/modules/task/database/task.tables";
import { TaskRepository } from "@repo/core/modules/task/database/task/task.repository";
import {
  TASK_REPOSITORY,
  type TaskRepositoryPort,
} from "@repo/core/modules/task/database/task/task.repository.port";
import { TaskSavedEvent } from "@repo/core/modules/task/domain/task/task-saved.event";
import { TaskAggregate } from "@repo/core/modules/task/domain/task/task.aggregate";
import { TaskMapper } from "@repo/core/modules/task/mappers/task.mapper";
import { createCoreTestingModule } from "@repo/core/test-utils/core-testing";
import {
  type DatabaseUnderTest,
  startDatabaseUnderTest,
  testDatabaseKind,
} from "@repo/core/test-utils/database-under-test";
import { postgresMigrations } from "@repo/db/postgres/postgres.migrations";
import { sqliteMigrations } from "@repo/db/sqlite/sqlite.migrations";
import { sql } from "kysely";
import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
} from "vitest";

@Module({
  providers: [
    CoreDatabaseModule.provideTables(TASK_DB),
    { provide: TASK_REPOSITORY, useClass: TaskRepository },
  ],
})
class TaskFixtureModule {}

@Module({ providers: [CoreDatabaseModule.provideTables(TASK_DB)] })
class TaskTableFixtureModule {}

const CREATED = new Date("2026-11-14T10:00:00.123Z");
const RETURNED = new Date("2026-12-30T08:00:00.000Z");
const LATER = new Date("2026-11-14T10:05:00.456Z");
const MOVED_ID = "0190a3c2-7b1e-7c00-8000-000000000000";
const OWNERSHIP = {
  orgId: "0190a3c2-7b1e-7c00-8000-0000000000aa",
  owner: "0190a3c2-7b1e-7c00-8000-0000000000bb",
};

const PERSONAL = {
  orgId: "0190a3c2-7b1e-7c00-8000-0000000000cc",
  owner: "0190a3c2-7b1e-7c00-8000-0000000000dd",
};

function remote(index: number, title: string): TaskAggregate {
  const changed = task(index, 0);
  changed.rename(title, LATER);
  return changed;
}

function task(index: number, position: number): TaskAggregate {
  return TaskAggregate.create({
    id: `0190a3c2-7b1e-7c00-8000-${String(index).padStart(12, "0")}`,
    prompt: `Task ${String(index)}\nwith details`,
    repoName: "platform",
    repoRemote: null,
    position,
    ownership: OWNERSHIP,
    at: CREATED,
  });
}

describe.runIf(testDatabaseKind() === "sqlite")(
  "TaskRepository, on SQLite only: the task outbox exists in the host's database alone",
  () => {
    let database: DatabaseUnderTest;
    let module: TestingModule;
    let tasks: TaskRepositoryPort;
    let db: TaskDb;

    beforeAll(async () => {
      database = await startDatabaseUnderTest("sqlite");
    });

    afterAll(async () => {
      await database?.stop();
    });

    beforeEach(async () => {
      await database.reset();
      ({ module } = await createCoreTestingModule({
        dialect: database.dialect(),
        migrations: sqliteMigrations,
        imports: [CqrsModule.forRoot(), TaskFixtureModule],
      }));
      tasks = module.get<symbol, TaskRepositoryPort>(TASK_REPOSITORY);
      db = module.get<symbol, TaskDb>(TASK_DB);
    });

    afterEach(async () => {
      await module.close();
    });

    const ORG_ID = OWNERSHIP.orgId;

    async function entries(): Promise<unknown[]> {
      return db
        .selectFrom("task_outbox")
        .select(["org_id", "task_id", "revision"])
        .orderBy("task_id")
        .execute();
    }

    function announced(): string[] {
      const seen: string[] = [];
      module
        .get(EventBus)
        .pipe(ofType(TaskSavedEvent))
        .subscribe((event) => seen.push(...event.taskIds));
      return seen;
    }

    async function opened(): Promise<void> {
      await db
        .insertInto("task_outbox_target")
        .values({ org_id: ORG_ID })
        .execute();
    }

    it("gives back a saved task with its synced columns, its title and its place", async () => {
      await tasks.save(task(1, 0.5));

      const found = await tasks.getById(task(1, 0.5).id);

      expect(found).not.toBeNull();
      expect({
        title: found?.title,
        repoName: found?.repoName,
        branch: found?.branch,
        position: found?.position,
        orgId: found?.orgId,
        owner: found?.owner,
        visibility: found?.visibility,
        createdAt: found?.createdAt,
        deletedAt: found?.deletedAt,
      }).toEqual({
        title: "Task 1",
        repoName: "platform",
        branch: null,
        position: 0.5,
        ...OWNERSHIP,
        visibility: "organization",
        createdAt: CREATED,
        deletedAt: null,
      });
    });

    it("lists the tasks by place, then by id", async () => {
      await tasks.save([task(1, 2), task(2, -1), task(3, 2), task(4, 0.25)]);

      expect((await tasks.findAll()).map((found) => found.title)).toEqual([
        "Task 2",
        "Task 4",
        "Task 1",
        "Task 3",
      ]);
    });

    it("writes a branch and a move over what was saved", async () => {
      const saved = task(1, 0);
      await tasks.save(saved);

      saved.onBranch("ada/task-1", LATER);
      saved.moveTo(-3, LATER);
      await tasks.save(saved);

      const found = await tasks.getById(saved.id);
      expect(found?.branch).toBe("ada/task-1");
      expect(found?.position).toBe(-3);
      expect(found?.updatedAt).toEqual(LATER);
    });

    it("gives back a task unpinned when it is made, then pinned, then unpinned again", async () => {
      const saved = task(1, 0);
      await tasks.save(saved);
      expect((await tasks.getById(saved.id))?.pinned).toBe(false);

      saved.pin(LATER);
      await tasks.save(saved);
      const pinned = await tasks.getById(saved.id);
      expect(pinned?.pinned).toBe(true);
      expect((await tasks.findAll()).map((found) => found.pinned)).toEqual([
        true,
      ]);

      pinned?.unpin(LATER);
      await tasks.save(pinned ?? saved);
      expect((await tasks.getById(saved.id))?.pinned).toBe(false);
    });

    it("deletes a task by marking it, and leaves it out afterwards", async () => {
      const saved = task(1, 0);
      await tasks.save([saved, task(2, 1)]);

      saved.delete(LATER);
      await expect(tasks.delete(saved)).resolves.toBe(true);
      await expect(tasks.delete(saved)).resolves.toBe(false);

      await expect(tasks.getById(saved.id)).resolves.toBeNull();
      expect((await tasks.findAll()).map((found) => found.title)).toEqual([
        "Task 2",
      ]);
      const row = await db
        .selectFrom("task")
        .select("deleted_at")
        .where("id", "=", saved.id)
        .executeTakeFirst();
      expect(row?.deleted_at).toEqual(LATER);
    });

    it("refuses to delete a task that was not marked deleted", async () => {
      await tasks.save(task(1, 0));

      await expect(tasks.delete(task(1, 0))).rejects.toThrow(/must be deleted/);
    });

    it("writes a task's state over what was saved, and a new task is on", async () => {
      const saved = task(1, 0);
      await tasks.save(saved);
      await expect(tasks.getById(saved.id)).resolves.toHaveProperty(
        "state",
        "on",
      );

      saved.turn("off", LATER);
      await tasks.save(saved);

      const found = await tasks.getById(saved.id);
      expect(found?.state).toBe("off");
      expect(found?.updatedAt).toEqual(LATER);
    });

    it("gives back an archived task with its date and its count of documents, then restored without them", async () => {
      const saved = task(1, 0);
      await tasks.save(saved);

      saved.archive({ documents: 4 }, LATER);
      await tasks.save(saved);
      const archived = await tasks.getById(saved.id);
      expect({
        archived: archived?.isArchived(),
        archivedAt: archived?.archivedAt,
        archivedDocuments: archived?.archivedDocuments,
        state: archived?.state,
        storedState: archived?.storedState,
      }).toEqual({
        archived: true,
        archivedAt: LATER,
        archivedDocuments: 4,
        state: "off",
        storedState: "archived",
      });

      const restoredAt = new Date("2026-11-14T10:06:00.789Z");
      archived?.restore(restoredAt);
      await tasks.save(archived ?? saved);
      const restored = await tasks.getById(saved.id);
      expect({
        archivedAt: restored?.archivedAt,
        archivedDocuments: restored?.archivedDocuments,
        storedState: restored?.storedState,
      }).toEqual({
        archivedAt: null,
        archivedDocuments: null,
        storedState: "off",
      });
    });

    it("leaves the archived tasks out of the list, and lists them apart by date of archive, the latest first, then by id", async () => {
      const first = task(1, 0);
      const second = task(2, 1);
      const third = task(3, 2);
      const deleted = task(4, 3);
      first.archive({ documents: null }, CREATED);
      second.archive({ documents: null }, LATER);
      third.archive({ documents: null }, LATER);
      deleted.archive({ documents: null }, LATER);
      deleted.delete(LATER);
      await tasks.save([first, second, third, deleted, task(5, 4)]);

      expect((await tasks.findAll()).map((found) => found.title)).toEqual([
        "Task 5",
      ]);
      expect((await tasks.findArchived()).map((found) => found.title)).toEqual([
        "Task 2",
        "Task 3",
        "Task 1",
      ]);
    });

    it("reads a task as archived by its date of archive, whatever its state says", async () => {
      const dated = task(1, 0);
      await tasks.save([dated, task(2, 1)]);
      await db
        .updateTable("task")
        .set({ archived_at: LATER })
        .where("id", "=", dated.id)
        .execute();

      expect((await tasks.findAll()).map((found) => found.title)).toEqual([
        "Task 2",
      ]);
      expect((await tasks.findArchived()).map((found) => found.title)).toEqual([
        "Task 1",
      ]);
    });

    it("writes 3,000 tasks at once, more than one statement can hold, and puts each in the outbox once", async () => {
      await opened();
      const many = Array.from({ length: 3000 }, (_, index) =>
        task(index, index),
      );

      await tasks.save(many);

      expect((await tasks.findAll()).map(({ id }) => id)).toEqual(
        many.map(({ id }) => id),
      );
      await expect(entries()).resolves.toHaveLength(3000);
    });

    it("finds the tasks of a list that are here, archived ones included, however long the list is", async () => {
      const archived = task(2, 1);
      archived.archive({ documents: null }, LATER);
      const deleted = task(3, 2);
      await tasks.save([task(1, 0), archived, deleted]);
      deleted.delete(LATER);
      await tasks.delete(deleted);
      const asked = Array.from({ length: 40_000 }, (_, at) => task(at, 0).id);

      const found = await tasks.findByIds(asked);

      expect(found.map(({ id }) => id).toSorted()).toEqual([
        task(1, 0).id,
        task(2, 0).id,
      ]);
    });

    it("finds the tasks of a list with the deleted ones when asked for them", async () => {
      const deleted = task(2, 1);
      await tasks.save([task(1, 0), deleted]);
      deleted.delete(LATER);
      await tasks.delete(deleted);

      const found = await tasks.findByIdsWithDeleted([
        task(1, 0).id,
        deleted.id,
        task(9, 0).id,
      ]);

      expect(
        found
          .map(({ id, orgId }) => [id, orgId])
          .toSorted(([a = ""], [b = ""]) => a.localeCompare(b)),
      ).toEqual([
        [task(1, 0).id, task(1, 0).orgId],
        [deleted.id, deleted.orgId],
      ]);
    });

    it("lists the tasks that are on in their order, and turns off those of a list in one write announced once", async () => {
      await opened();
      const off = task(3, 0);
      off.turn("off", CREATED);
      const archived = task(4, 3);
      archived.archive({ documents: null }, LATER);
      await tasks.save([task(1, 2), task(2, 1), off, archived, task(5, 4)]);
      await db.deleteFrom("task_outbox").execute();
      const turnedOn = async () =>
        (await tasks.findTurnedOn()).map(({ id }) => id);
      const events: TaskSavedEvent[] = [];
      module
        .get(EventBus)
        .pipe(ofType(TaskSavedEvent))
        .subscribe((event) => events.push(event));
      await expect(turnedOn()).resolves.toEqual([
        task(2, 0).id,
        task(1, 0).id,
        task(5, 0).id,
      ]);

      const turned = await tasks.turnTogether(
        [1, 2, 3, 4].map((index) => task(index, 0).id),
        { state: "off", at: LATER },
      );

      expect(turned.map(({ id }) => id).toSorted()).toEqual([
        task(1, 0).id,
        task(2, 0).id,
      ]);
      await expect(turnedOn()).resolves.toEqual([task(5, 0).id]);
      await expect(tasks.getById(task(1, 0).id)).resolves.toMatchObject({
        state: "off",
        updatedAt: LATER,
      });
      await expect(tasks.getById(off.id)).resolves.toMatchObject({
        updatedAt: CREATED,
      });
      await expect(entries()).resolves.toEqual([
        { org_id: ORG_ID, task_id: task(1, 0).id, revision: 1 },
        { org_id: ORG_ID, task_id: task(2, 0).id, revision: 1 },
      ]);
      expect(events).toEqual([new TaskSavedEvent(turned.map(({ id }) => id))]);
    });

    describe("the outbox", () => {
      it("puts nothing in the outbox alone, and still announces the write", async () => {
        const seen = announced();

        await tasks.save(task(1, 0));

        await expect(entries()).resolves.toEqual([]);
        expect(seen).toEqual([task(1, 0).id]);
      });

      it("puts one entry per task written in the outbox once it is open, under the organisation of the task", async () => {
        await opened();

        await tasks.save([task(1, 0), task(2, 1)]);

        await expect(entries()).resolves.toEqual([
          { org_id: ORG_ID, task_id: task(1, 0).id, revision: 1 },
          { org_id: ORG_ID, task_id: task(2, 1).id, revision: 1 },
        ]);
      });

      it("keeps one entry for ten writes of the same task, at revision 10", async () => {
        await opened();
        const saved = task(1, 0);

        for (let write = 0; write < 10; write += 1) {
          saved.rename(`Task 1, take ${String(write)}`, LATER);
          await tasks.save(saved);
        }

        await expect(entries()).resolves.toEqual([
          { org_id: ORG_ID, task_id: saved.id, revision: 10 },
        ]);
      });

      it("puts a deletion in the outbox once, and announces it", async () => {
        await opened();
        const saved = task(1, 0);
        await tasks.save(saved);
        const seen = announced();

        saved.delete(LATER);
        await tasks.delete(saved);
        await tasks.delete(saved);

        await expect(entries()).resolves.toEqual([
          { org_id: ORG_ID, task_id: saved.id, revision: 2 },
        ]);
        expect(seen).toEqual([saved.id]);
      });

      it("moves a task to its organisation without the rest of the copy it read, queued and announced", async () => {
        const local = { orgId: "local", owner: "me" };
        await opened();
        await tasks.save([
          TaskAggregate.create({
            id: MOVED_ID,
            prompt: "Fix the login",
            repoName: "platform",
            repoRemote: null,
            position: 0,
            ownership: local,
            at: CREATED,
          }),
          task(2, 1),
        ]);
        const read = await tasks.getById(MOVED_ID);
        const renamed = await tasks.getById(MOVED_ID);
        if (read === null || renamed === null) throw new Error("no task");
        renamed.rename("My own name", LATER);
        await tasks.save(renamed);
        const seen = announced();

        read.moveToOrganisation({
          to: OWNERSHIP,
          attached: new Set([ORG_ID]),
          at: LATER,
        });
        await tasks.moveToOrganisation(read);
        await tasks.moveToOrganisation(read);

        const moved = await tasks.getById(MOVED_ID);
        expect(moved).toMatchObject({ ...OWNERSHIP, title: "My own name" });
        expect(moved?.updatedAt).toEqual(LATER);
        expect(seen).toEqual([MOVED_ID, MOVED_ID]);
        await expect(entries()).resolves.toEqual([
          { org_id: ORG_ID, task_id: MOVED_ID, revision: 2 },
          { org_id: ORG_ID, task_id: task(2, 1).id, revision: 1 },
        ]);
      });

      it("gives the tasks of one organisation back to Personal, archived ones too, and drops what waited for it alone", async () => {
        const other = "0190a3c2-7b1e-7c00-8000-0000000000cc";
        const local = { orgId: "local", owner: "me" };
        await opened();
        await db
          .insertInto("task_outbox_target")
          .values({ org_id: other })
          .execute();
        const archived = task(2, 1);
        archived.archive({ documents: 1 }, LATER);
        const elsewhere = TaskAggregate.create({
          id: MOVED_ID,
          prompt: "Dark mode",
          repoName: "platform",
          repoRemote: null,
          position: 2,
          ownership: { orgId: other, owner: "me elsewhere" },
          at: CREATED,
        });
        await tasks.save([task(1, 0), archived, elsewhere]);
        const seen = announced();

        await tasks.returnToPersonal({
          orgId: ORG_ID,
          taskIds: null,
          to: local,
          at: RETURNED,
        });

        const rows = [
          ...(await tasks.findAll()),
          ...(await tasks.findArchived()),
        ];
        expect(
          rows.map(({ id, orgId, owner, updatedAt }) => ({
            id,
            orgId,
            owner,
            updatedAt,
          })),
        ).toEqual([
          { id: task(1, 0).id, ...local, updatedAt: RETURNED },
          {
            id: MOVED_ID,
            orgId: other,
            owner: "me elsewhere",
            updatedAt: CREATED,
          },
          { id: archived.id, ...local, updatedAt: RETURNED },
        ]);
        expect(seen.toSorted()).toEqual([task(1, 0).id, archived.id]);
        await expect(entries()).resolves.toEqual([
          { org_id: other, task_id: MOVED_ID, revision: 1 },
        ]);
      });

      it("writes neither the task nor the entry, and announces nothing, when the transaction fails", async () => {
        await opened();
        await sql`create trigger refuse_outbox before insert on task_outbox begin select raise(abort, 'refused'); end`.execute(
          db,
        );
        const seen = announced();

        await expect(tasks.save(task(1, 0))).rejects.toThrow(/refused/u);

        await expect(tasks.findAll()).resolves.toEqual([]);
        expect(seen).toEqual([]);
      });
    });

    describe("applying a change pulled from the server", () => {
      it("writes the change over the task here, keeps the server's time, and neither fills the outbox nor announces", async () => {
        await opened();
        await tasks.save(task(1, 0));
        await db.deleteFrom("task_outbox").execute();
        const seen = announced();

        await tasks.applyRemote([remote(1, "From the other Mac")]);

        const found = await tasks.getById(task(1, 0).id);
        expect(found?.title).toBe("From the other Mac");
        expect(found?.updatedAt).toEqual(LATER);
        expect(found?.owner).toBe(OWNERSHIP.owner);
        await expect(entries()).resolves.toEqual([]);
        expect(seen).toEqual([]);
      });

      it("leaves a Personal task alone when the server sends a task of the same id", async () => {
        const personal = task(1, 0);
        await tasks.save(personal);
        await db
          .updateTable("task")
          .set({ org_id: PERSONAL.orgId, owner: PERSONAL.owner })
          .where("id", "=", personal.id)
          .execute();

        await tasks.applyRemote([remote(1, "From the other Mac")]);

        const found = await tasks.getById(personal.id);
        expect(found?.title).toBe("Task 1");
        expect(found?.updatedAt).toEqual(CREATED);
        expect(found?.orgId).toBe(PERSONAL.orgId);
      });

      it("leaves out a task this device does not have", async () => {
        await tasks.applyRemote([remote(1, "From the other Mac")]);

        await expect(tasks.getById(task(1, 0).id)).resolves.toBeNull();
      });

      it("keeps the local version of a task whose write waits in the outbox", async () => {
        await opened();
        const local = task(1, 0);
        local.rename("Written here", CREATED);
        await tasks.save(local);

        await tasks.applyRemote([remote(1, "From the other Mac")]);

        expect((await tasks.getById(local.id))?.title).toBe("Written here");
      });

      it("leaves the echo of its own push alone", async () => {
        const local = task(1, 0);
        local.rename("Pushed from here", LATER);
        await tasks.save(local);
        await sql`create trigger refuse_task_update before update on task begin select raise(abort, 'updated'); end`.execute(
          db,
        );

        await expect(
          tasks.applyRemote([remote(1, "Pushed from here")]),
        ).resolves.toBeUndefined();
      });
    });

    describe("where a newer server may send a state this version does not know", () => {
      it("keeps the unknown state, reads it as on, and writes it back unchanged on a rename", async () => {
        const saved = task(1, 0);
        await tasks.save(saved);
        await db
          .updateTable("task")
          .set({ state: "paused" })
          .where("id", "=", saved.id)
          .execute();

        const found = await tasks.getById(saved.id);
        expect(found?.state).toBe("on");
        found?.rename("Task 1 renamed", LATER);
        if (found) await tasks.save(found);

        const row = await db
          .selectFrom("task")
          .select(["state", "title"])
          .where("id", "=", saved.id)
          .executeTakeFirst();
        expect(row).toEqual({ state: "paused", title: "Task 1 renamed" });
      });
    });
  },
);

describe.runIf(testDatabaseKind() === "postgres")(
  "the task table on Postgres, which checks the states it holds",
  () => {
    const mapper = new TaskMapper();
    let database: DatabaseUnderTest;
    let module: TestingModule;
    let db: TaskDb;

    beforeAll(async () => {
      database = await startDatabaseUnderTest("postgres");
    });

    afterAll(async () => {
      await database?.stop();
    });

    beforeEach(async () => {
      await database.reset();
      ({ module } = await createCoreTestingModule({
        dialect: database.dialect(),
        migrations: postgresMigrations,
        imports: [TaskTableFixtureModule],
      }));
      db = module.get<symbol, TaskDb>(TASK_DB);
    });

    afterEach(async () => {
      await module.close();
    });

    async function written(saved: TaskAggregate): Promise<void> {
      await db.insertInto("task").values(mapper.toPersistence(saved)).execute();
    }

    it("accepts an archived task", async () => {
      const saved = task(1, 0);
      saved.archive({ documents: 2 }, LATER);
      await written(saved);

      const row = await db
        .selectFrom("task")
        .select("state")
        .where("id", "=", saved.id)
        .executeTakeFirst();
      expect(row?.state).toBe("archived");
    });

    it("refuses a state that is neither on, off nor archived", async () => {
      const saved = task(1, 0);
      await written(saved);

      await expect(
        db
          .updateTable("task")
          .set({ state: "paused" })
          .where("id", "=", saved.id)
          .execute(),
      ).rejects.toThrow(/task_state_check/);
    });
  },
);
