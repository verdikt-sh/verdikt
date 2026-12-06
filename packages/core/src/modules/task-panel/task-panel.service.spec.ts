import type { TestingModule } from "@nestjs/testing";
import { CoreTaskPanelModule } from "@repo/core/modules/task-panel/task-panel.module";
import {
  type TaskPanelCopy,
  TaskPanelService,
} from "@repo/core/modules/task-panel/task-panel.service";
import { createCoreTestingModule } from "@repo/core/test-utils/core-testing";
import { InMemoryDatabaseDialectAdapter } from "@repo/core/test-utils/fake-adapters";
import { sqliteMigrations } from "@repo/db/sqlite/sqlite.migrations";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

const TASK = "0190a3c2-7b1e-7c00-8000-000000000001";
const OTHER_TASK = "0190a3c2-7b1e-7c00-8000-000000000002";

function copy(taskId: string, path: string): TaskPanelCopy {
  return {
    taskId,
    tabs: [
      { path, view: null, at: null, lines: null, scroll: null, thread: null },
    ],
    active: path,
    full: false,
    dw: null,
    search: null,
    viewPosition: 360,
    lastSessionId: null,
    savedAt: 1,
  };
}

describe("TaskPanelService", () => {
  let module: TestingModule;
  let panels: TaskPanelService;

  beforeEach(async () => {
    ({ module } = await createCoreTestingModule({
      dialect: new InMemoryDatabaseDialectAdapter(),
      migrations: sqliteMigrations,
      imports: [CoreTaskPanelModule],
    }));
    panels = module.get(TaskPanelService);
  });

  afterEach(async () => {
    await module.close();
  });

  it("forgets the panel of a task and keeps the others", async () => {
    await panels.keep(copy(TASK, "plan.md"));
    await panels.keep(copy(OTHER_TASK, "notes.md"));

    await panels.forgetTask(TASK);

    await expect(panels.list()).resolves.toEqual([
      copy(OTHER_TASK, "notes.md"),
    ]);
  });
});
