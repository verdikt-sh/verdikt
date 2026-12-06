import { CqrsModule, QueryBus } from "@nestjs/cqrs";
import type { TestingModule } from "@nestjs/testing";
import { ListTaskPanelsQuery } from "@repo/core/modules/task-panel/queries/list-task-panels/list-task-panels.query";
import { CoreTaskPanelModule } from "@repo/core/modules/task-panel/task-panel.module";
import {
  type TaskPanelCopy,
  TaskPanelService,
} from "@repo/core/modules/task-panel/task-panel.service";
import { createCoreTestingModule } from "@repo/core/test-utils/core-testing";
import { InMemoryDatabaseDialectAdapter } from "@repo/core/test-utils/fake-adapters";
import { sqliteMigrations } from "@repo/db/sqlite/sqlite.migrations";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

const KEPT: TaskPanelCopy = {
  taskId: "0190a3c2-7b1e-7c00-8000-000000000001",
  tabs: [
    {
      path: "plan.md",
      view: "source",
      at: null,
      lines: "3-9",
      scroll: { x: 0, y: 120, fingerprint: "1200x800" },
      thread: null,
    },
  ],
  active: "plan.md",
  full: true,
  dw: 640,
  search: "rollout",
  viewPosition: 360,
  lastSessionId: "0190a3c2-7b1e-7c00-9000-000000000001",
  savedAt: 1700,
};

describe("ListTaskPanelsQueryHandler", () => {
  let module: TestingModule;

  beforeEach(async () => {
    ({ module } = await createCoreTestingModule({
      dialect: new InMemoryDatabaseDialectAdapter(),
      migrations: sqliteMigrations,
      imports: [CqrsModule.forRoot(), CoreTaskPanelModule],
    }));
    await module.init();
  });

  afterEach(async () => {
    await module.close();
  });

  it("answers no panel while no task kept one", async () => {
    await expect(
      module.get(QueryBus).execute(new ListTaskPanelsQuery()),
    ).resolves.toEqual([]);
  });

  it("answers every kept panel with its tabs, its view, its last session and its time", async () => {
    await module.get(TaskPanelService).keep(KEPT);

    await expect(
      module.get(QueryBus).execute(new ListTaskPanelsQuery()),
    ).resolves.toEqual([KEPT]);
  });
});
