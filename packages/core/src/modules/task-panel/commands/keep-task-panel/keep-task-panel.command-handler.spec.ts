import { CommandBus, CqrsModule } from "@nestjs/cqrs";
import type { TestingModule } from "@nestjs/testing";
import { KeepTaskPanelCommand } from "@repo/core/modules/task-panel/commands/keep-task-panel/keep-task-panel.command";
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

function copy(paths: readonly string[], savedAt: number): TaskPanelCopy {
  return {
    taskId: TASK,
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
    lastSessionId: null,
    savedAt,
  };
}

describe("KeepTaskPanelCommandHandler", () => {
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

  it("keeps the panel the command carries", async () => {
    await module
      .get(CommandBus)
      .execute(new KeepTaskPanelCommand(copy(["plan.md"], 10)));

    await expect(module.get(TaskPanelService).list()).resolves.toEqual([
      copy(["plan.md"], 10),
    ]);
  });

  it("does not let an older copy replace a newer one", async () => {
    const bus = module.get(CommandBus);

    await bus.execute(new KeepTaskPanelCommand(copy(["plan.md", "a.md"], 20)));
    await bus.execute(new KeepTaskPanelCommand(copy(["plan.md"], 10)));

    await expect(module.get(TaskPanelService).list()).resolves.toEqual([
      copy(["plan.md", "a.md"], 20),
    ]);
  });
});
