import { Module } from "@nestjs/common";
import type { TestingModule } from "@nestjs/testing";
import { CoreDatabaseModule } from "@repo/core/modules/database/database.module";
import {
  TASK_PANEL_DB,
  type TaskPanelDb,
} from "@repo/core/modules/task-panel/database/task-panel.tables";
import { TaskPanelRepository } from "@repo/core/modules/task-panel/database/task-panel/task-panel.repository";
import {
  TASK_PANEL_REPOSITORY,
  type TaskPanelRepositoryPort,
} from "@repo/core/modules/task-panel/database/task-panel/task-panel.repository.port";
import { TaskPanelAggregate } from "@repo/core/modules/task-panel/domain/task-panel/task-panel.aggregate";
import type { TaskPanel } from "@repo/core/modules/task-panel/domain/task-panel/task-panel.catalog";
import { createCoreTestingModule } from "@repo/core/test-utils/core-testing";
import {
  startDatabaseUnderTest,
  testDatabaseKind,
} from "@repo/core/test-utils/database-under-test";
import { sqliteMigrations } from "@repo/db/sqlite/sqlite.migrations";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

@Module({
  providers: [
    CoreDatabaseModule.provideTables(TASK_PANEL_DB),
    { provide: TASK_PANEL_REPOSITORY, useClass: TaskPanelRepository },
  ],
})
class TaskPanelFixtureModule {}

const TASK = "0190a3c2-7b1e-7c00-8000-000000000001";
const OTHER_TASK = "0190a3c2-7b1e-7c00-8000-000000000002";
const FIRST = new Date("2026-12-05T10:00:00.000Z");
const SECOND = new Date("2026-12-05T11:00:00.000Z");

function panelWith(paths: readonly string[]): TaskPanel {
  return {
    tabs: paths.map((path) => ({
      path,
      view: null,
      at: null,
      lines: null,
      scroll: null,
      thread: null,
    })),
    active: paths.at(-1) ?? null,
    full: false,
    dw: null,
    search: null,
    viewPosition: null,
  };
}

function kept(input: {
  taskId?: string;
  paths: readonly string[];
  savedAt: number;
  at: Date;
}): TaskPanelAggregate {
  return TaskPanelAggregate.keep({
    taskId: input.taskId ?? TASK,
    panel: panelWith(input.paths),
    lastSessionId: null,
    savedAt: input.savedAt,
    at: input.at,
  });
}

describe.runIf(testDatabaseKind() === "sqlite")(
  "TaskPanelRepository, on SQLite only: task panels live in the host's database alone",
  () => {
    let module: TestingModule;
    let panels: TaskPanelRepositoryPort;
    let db: TaskPanelDb;

    beforeEach(async () => {
      const database = await startDatabaseUnderTest("sqlite");
      ({ module } = await createCoreTestingModule({
        dialect: database.dialect(),
        migrations: sqliteMigrations,
        imports: [TaskPanelFixtureModule],
      }));
      panels = module.get<symbol, TaskPanelRepositoryPort>(
        TASK_PANEL_REPOSITORY,
      );
      db = module.get<symbol, TaskPanelDb>(TASK_PANEL_DB);
    });

    afterEach(async () => {
      await module.close();
    });

    it("gives back a kept panel as it was kept", async () => {
      await panels.save(kept({ paths: ["plan.md"], savedAt: 10, at: FIRST }));

      const found = await panels.getById(TASK);

      expect(found?.panel).toEqual(panelWith(["plan.md"]));
      expect(found?.savedAt).toBe(10);
      expect(found?.createdAt).toEqual(FIRST);
    });

    it("replaces a panel by a newer copy and keeps when the panel was first kept", async () => {
      await panels.save(kept({ paths: ["plan.md"], savedAt: 10, at: FIRST }));
      await panels.save(
        kept({ paths: ["plan.md", "notes.md"], savedAt: 20, at: SECOND }),
      );

      const found = await panels.getById(TASK);

      expect(found?.panel).toEqual(panelWith(["plan.md", "notes.md"]));
      expect(found?.createdAt).toEqual(FIRST);
      expect(found?.updatedAt).toEqual(SECOND);
    });

    it("keeps the newer panel when an older copy arrives after it", async () => {
      await panels.save(
        kept({ paths: ["plan.md", "notes.md"], savedAt: 20, at: FIRST }),
      );
      await panels.save(kept({ paths: ["plan.md"], savedAt: 10, at: SECOND }));

      const found = await panels.getById(TASK);

      expect(found?.panel).toEqual(panelWith(["plan.md", "notes.md"]));
      expect(found?.savedAt).toBe(20);
    });

    it("lists every task's panel and skips a panel it cannot read", async () => {
      await panels.save([
        kept({ paths: ["plan.md"], savedAt: 1, at: FIRST }),
        kept({ taskId: OTHER_TASK, paths: ["a.md"], savedAt: 2, at: FIRST }),
      ]);
      await db
        .updateTable("task_panel")
        .set({ panel: '{"v":9,"value":{}}' })
        .where("task_id", "=", OTHER_TASK)
        .execute();

      const all = await panels.findAll();

      expect(all.map((panel) => panel.taskId)).toEqual([TASK]);
    });

    it("deletes one panel, and says when there was none left to delete", async () => {
      const panel = kept({ paths: ["plan.md"], savedAt: 1, at: FIRST });
      await panels.save([
        panel,
        kept({ taskId: OTHER_TASK, paths: ["a.md"], savedAt: 2, at: FIRST }),
      ]);

      await expect(panels.delete(panel)).resolves.toBe(true);
      await expect(panels.delete(panel)).resolves.toBe(false);

      const left = await panels.findAll();
      expect(left.map(({ taskId }) => taskId)).toEqual([OTHER_TASK]);
    });

    it("forgets the panel of one task and leaves the others", async () => {
      await panels.save([
        kept({ paths: ["plan.md"], savedAt: 1, at: FIRST }),
        kept({ taskId: OTHER_TASK, paths: ["a.md"], savedAt: 2, at: FIRST }),
      ]);

      await panels.deleteByTask(TASK);

      expect(await panels.getById(TASK)).toBeNull();
      expect(await panels.getById(OTHER_TASK)).not.toBeNull();
    });
  },
);
