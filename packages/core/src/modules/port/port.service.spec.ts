import type { TestingModule } from "@nestjs/testing";
import {
  PORT_RANGE_REPOSITORY,
  type PortRangeRepositoryPort,
} from "@repo/core/modules/port/database/port-range/port-range.repository.port";
import { CorePortModule } from "@repo/core/modules/port/port.module";
import { PortService } from "@repo/core/modules/port/port.service";
import { createCoreTestingModule } from "@repo/core/test-utils/core-testing";
import { startDatabaseUnderTest } from "@repo/core/test-utils/database-under-test";
import { sqliteMigrations } from "@repo/db/sqlite/sqlite.migrations";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

function taskId(index: number): string {
  return `0190a3c2-7b1e-7c00-8000-${String(index).padStart(12, "0")}`;
}

describe("PortService", () => {
  let module: TestingModule;
  let ports: PortService;

  beforeEach(async () => {
    ({ module } = await createCoreTestingModule({
      dialect: (await startDatabaseUnderTest("sqlite")).dialect(),
      migrations: sqliteMigrations,
      imports: [CorePortModule],
    }));
    await module.init();
    ports = module.get(PortService);
  });

  afterEach(async () => {
    await module.close();
  });

  it("gives each of fifty tasks claimed at once a range of ten ports of its own", async () => {
    const claimed = await Promise.all(
      Array.from({ length: 50 }, (_, index) => ports.claim(taskId(index))),
    );

    const bases = claimed.map((range) => range.base).toSorted((a, b) => a - b);
    expect(claimed.every((range) => range.size === 10)).toBe(true);
    for (const [index, base] of bases.entries()) {
      expect(base).toBe(4300 + index * 10);
    }
  });

  it("gives a task the same range every time, and finds it", async () => {
    const first = await ports.claim(taskId(1));

    await expect(ports.claim(taskId(1))).resolves.toEqual(first);
    await expect(ports.find(taskId(1))).resolves.toEqual({
      base: 4300,
      size: 10,
    });
    await expect(ports.find(taskId(2))).resolves.toBeNull();
  });

  it("gives each lane worktree a range of its own, apart from its task's, and takes it back", async () => {
    const task = await ports.claim(taskId(1));

    const api = await ports.claimLane("lane-api");
    const web = await ports.claimLane("lane-web");

    expect([task.base, api.base, web.base]).toEqual([4300, 4310, 4320]);
    await expect(ports.claimLane("lane-api")).resolves.toEqual(api);
    await expect(ports.findLane("lane-web")).resolves.toEqual(web);
    await ports.releaseLane("lane-api");
    await expect(ports.findLane("lane-api")).resolves.toBeNull();
    await expect(ports.find(taskId(1))).resolves.toEqual(task);
  });

  it("finds the ranges of many tasks and of many lane worktrees, each under its own id, and leaves out those without one", async () => {
    const task = await ports.claim(taskId(1));
    const other = await ports.claim(taskId(2));
    const api = await ports.claimLane("lane-api");

    await expect(
      ports.findEach([taskId(2), taskId(9), taskId(1)]),
    ).resolves.toEqual(
      new Map([
        [taskId(1), task],
        [taskId(2), other],
      ]),
    );
    await expect(ports.findEachLane(["lane-api", "lane-web"])).resolves.toEqual(
      new Map([["lane-api", api]]),
    );
  });

  it("releases a task's range, which the next task then takes", async () => {
    await ports.claim(taskId(1));
    await ports.claim(taskId(2));

    await ports.release(taskId(1));
    await ports.release(taskId(9));

    await expect(ports.find(taskId(1))).resolves.toBeNull();
    await expect(ports.claim(taskId(3))).resolves.toEqual({
      base: 4300,
      size: 10,
    });
    await expect(ports.find(taskId(2))).resolves.toEqual({
      base: 4310,
      size: 10,
    });
  });

  it("refuses with PORT.NONE_FREE when every range is taken", async () => {
    const ranges = module.get<symbol, PortRangeRepositoryPort>(
      PORT_RANGE_REPOSITORY,
    );
    vi.spyOn(ranges, "claim").mockResolvedValueOnce(null);

    await expect(ports.claim(taskId(1))).rejects.toMatchObject({
      code: "PORT.NONE_FREE",
    });
  });
});
