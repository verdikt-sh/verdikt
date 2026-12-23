import { Module } from "@nestjs/common";
import { CqrsModule } from "@nestjs/cqrs";
import type { TestingModule } from "@nestjs/testing";
import { CoreDatabaseModule } from "@repo/core/modules/database/database.module";
import { CorePreferenceModule } from "@repo/core/modules/preference/preference.module";
import {
  TASK_DB,
  type TaskDb,
} from "@repo/core/modules/task/database/task.tables";
import { TaskRepository } from "@repo/core/modules/task/database/task/task.repository";
import {
  TASK_REPOSITORY,
  type TaskRepositoryPort,
} from "@repo/core/modules/task/database/task/task.repository.port";
import { TaskAggregate } from "@repo/core/modules/task/domain/task/task.aggregate";
import { TaskOutboxService } from "@repo/core/modules/task/services/task-outbox/task-outbox.service";
import { createCoreTestingModule } from "@repo/core/test-utils/core-testing";
import { startDatabaseUnderTest } from "@repo/core/test-utils/database-under-test";
import { sqliteMigrations } from "@repo/db/sqlite/sqlite.migrations";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

@Module({
  imports: [CorePreferenceModule],
  providers: [
    CoreDatabaseModule.provideTables(TASK_DB),
    { provide: TASK_REPOSITORY, useClass: TaskRepository },
    TaskOutboxService,
  ],
})
class TaskOutboxFixtureModule {}

const CREATED = new Date("2026-11-14T10:00:00.123Z");
const LOCAL = {
  orgId: "0190a3c2-7b1e-7c00-8000-0000000000aa",
  owner: "0190a3c2-7b1e-7c00-8000-0000000000bb",
};
const ORGANISATION = {
  orgId: "0193f5a0-7c1e-7a00-8000-000000000001",
  owner: "0193f5a0-7c1e-7a00-8000-000000000002",
};

const CONTOSO_ID = "0193f5a0-7c1e-7a00-8000-0000000000c1";

function task(index: number, ownership = LOCAL): TaskAggregate {
  return TaskAggregate.create({
    id: `0190a3c2-7b1e-7c00-8000-00000000000${String(index)}`,
    prompt: `Task ${String(index)}`,
    repoName: "platform",
    repoRemote: null,
    position: index,
    ownership,
    at: CREATED,
  });
}

function taskAt(index: number, at: Date): TaskAggregate {
  return TaskAggregate.create({
    id: `0190a3c2-7b1e-7c00-8000-00000000000${String(index)}`,
    prompt: `Task ${String(index)}`,
    repoName: "platform",
    repoRemote: "github.com/verdikt-sh/verdikt",
    position: index,
    ownership: ORGANISATION,
    at,
  });
}

const FIRST = new Date("2026-11-14T10:00:01.000Z");
const SECOND = new Date("2026-11-14T10:00:02.000Z");
const LEFT_AT = new Date("2026-11-14T10:00:03.000Z");
const THIRD = new Date("2026-11-14T10:00:04.000Z");

describe("TaskOutboxService", () => {
  let module: TestingModule;
  let outbox: TaskOutboxService;
  let tasks: TaskRepositoryPort;
  let db: TaskDb;

  beforeEach(async () => {
    const database = await startDatabaseUnderTest("sqlite");
    ({ module } = await createCoreTestingModule({
      dialect: database.dialect(),
      migrations: sqliteMigrations,
      imports: [CqrsModule.forRoot(), TaskOutboxFixtureModule],
    }));
    outbox = module.get(TaskOutboxService);
    tasks = module.get<symbol, TaskRepositoryPort>(TASK_REPOSITORY);
    db = module.get<symbol, TaskDb>(TASK_DB);
  });

  afterEach(async () => {
    await module.close();
  });

  async function targets(): Promise<string[]> {
    const rows = await db
      .selectFrom("task_outbox_target")
      .select("org_id")
      .execute();
    return rows.map((row) => row.org_id);
  }

  it("opens the outbox of each organisation beside the others, twice without harm, and closes one alone", async () => {
    await outbox.open(ORGANISATION.orgId);
    await outbox.open(ORGANISATION.orgId);
    await outbox.open(CONTOSO_ID);
    expect((await targets()).toSorted()).toEqual(
      [ORGANISATION.orgId, CONTOSO_ID].toSorted(),
    );

    await outbox.close(ORGANISATION.orgId);

    await expect(targets()).resolves.toEqual([CONTOSO_ID]);
  });

  it("queues each task for its own organisation alone, and a Personal task for none", async () => {
    await outbox.open(ORGANISATION.orgId);
    await outbox.open(CONTOSO_ID);

    await tasks.save([
      task(1, ORGANISATION),
      task(2, { orgId: CONTOSO_ID, owner: ORGANISATION.owner }),
      task(3),
    ]);

    await expect(outbox.waiting(ORGANISATION)).resolves.toBe(1);
    await expect(
      outbox.waiting({ orgId: CONTOSO_ID, owner: ORGANISATION.owner }),
    ).resolves.toBe(1);
    await expect(outbox.waiting(LOCAL)).resolves.toBe(0);
  });

  it("counts what waits for an organisation, and keeps it once the outbox is closed", async () => {
    await outbox.open(ORGANISATION.orgId);
    await tasks.save([task(1, ORGANISATION), task(2, ORGANISATION)]);

    await outbox.close(ORGANISATION.orgId);
    await tasks.save(task(3, ORGANISATION));

    await expect(targets()).resolves.toEqual([]);
    await expect(outbox.waiting(ORGANISATION)).resolves.toBe(2);
    await expect(outbox.waiting(LOCAL)).resolves.toBe(0);
  });

  it("hands a page of the tasks to upload, in the order they changed, from where the last page ended", async () => {
    await tasks.save([taskAt(3, FIRST), taskAt(2, SECOND), taskAt(1, SECOND)]);

    const first = await outbox.uploadPage({
      ...ORGANISATION,
      since: null,
      after: null,
      limit: 2,
    });
    expect(first.map(({ id }) => id)).toEqual([
      taskAt(3, FIRST).id,
      taskAt(1, SECOND).id,
    ]);
    expect(first[0]).toEqual({
      id: taskAt(3, FIRST).id,
      visibility: "organization",
      createdAt: FIRST.toISOString(),
      updatedAt: FIRST.toISOString(),
      deletedAt: null,
      title: "Task 3",
      repoName: "platform",
      repoRemote: "github.com/verdikt-sh/verdikt",
      branch: null,
      position: 3,
      state: "on",
      pinned: false,
      archivedAt: null,
      archivedDocuments: null,
    });

    const next = await outbox.uploadPage({
      ...ORGANISATION,
      since: null,
      after: { updatedAt: SECOND, id: taskAt(1, SECOND).id },
      limit: 2,
    });
    expect(next.map(({ id }) => id)).toEqual([taskAt(2, SECOND).id]);
  });

  it("uploads the archived tasks but no deleted one the first time, nor the tasks of another organisation", async () => {
    const archived = taskAt(1, FIRST);
    archived.archive({ documents: 4 }, SECOND);
    const deleted = taskAt(2, FIRST);
    deleted.delete(SECOND);
    await tasks.save([archived, deleted, task(3)]);
    const scope = { ...ORGANISATION, since: null };

    const page = await outbox.uploadPage({ ...scope, after: null, limit: 10 });

    expect(page).toEqual([
      expect.objectContaining({
        id: archived.id,
        state: "archived",
        archivedAt: SECOND.toISOString(),
        archivedDocuments: 4,
      }),
    ]);
    await expect(outbox.uploadCount(scope)).resolves.toBe(1);
  });

  it("uploads only what changed since the Mac left the organisation, deletions included, when it comes back", async () => {
    const deleted = taskAt(1, FIRST);
    deleted.delete(THIRD);
    await tasks.save([deleted, taskAt(2, FIRST), taskAt(3, THIRD)]);
    const scope = { ...ORGANISATION, since: LEFT_AT };

    const page = await outbox.uploadPage({ ...scope, after: null, limit: 10 });

    expect(page.map(({ id, deletedAt }) => [id, deletedAt])).toEqual([
      [deleted.id, THIRD.toISOString()],
      [taskAt(3, THIRD).id, null],
    ]);
    await expect(outbox.uploadCount(scope)).resolves.toBe(2);
  });

  it("hands what waits in the outbox as the task reads now, with the revision that waits", async () => {
    await outbox.open(ORGANISATION.orgId);
    const saved = taskAt(1, FIRST);
    await tasks.save(saved);
    saved.rename("Fix the login", SECOND);
    await tasks.save(saved);

    const waiting = await outbox.outboxPage(ORGANISATION, 10);

    expect(waiting).toEqual([
      {
        args: expect.objectContaining({
          id: saved.id,
          title: "Fix the login",
          updatedAt: SECOND.toISOString(),
        }),
        revision: 2,
      },
    ]);
    await expect(outbox.outboxPage(LOCAL, 10)).resolves.toEqual([]);
  });

  it("acknowledges an entry only at the revision sent, and keeps one written again since", async () => {
    await outbox.open(ORGANISATION.orgId);
    const one = taskAt(1, FIRST);
    const two = taskAt(2, FIRST);
    await tasks.save([one, two]);
    two.rename("Ship the export", SECOND);
    await tasks.save(two);

    await outbox.acknowledge(ORGANISATION, [
      { id: one.id, revision: 1 },
      { id: two.id, revision: 1 },
    ]);

    const left = await outbox.outboxPage(ORGANISATION, 10);
    expect(left.map(({ args }) => args.id)).toEqual([two.id]);
  });

  it("drops the entries the server refused", async () => {
    await outbox.open(ORGANISATION.orgId);
    await tasks.save([taskAt(1, FIRST), taskAt(2, FIRST)]);

    await outbox.drop(ORGANISATION, [taskAt(1, FIRST).id]);
    await outbox.acknowledge(ORGANISATION, []);
    await outbox.drop(ORGANISATION, []);

    await expect(outbox.waiting(ORGANISATION)).resolves.toBe(1);
  });
});
