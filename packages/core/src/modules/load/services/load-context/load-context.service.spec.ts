import { LoadContextService } from "@repo/core/modules/load/services/load-context/load-context.service";
import { PortService } from "@repo/core/modules/port/port.service";
import { SessionService } from "@repo/core/modules/session/session.service";
import { SystemService } from "@repo/core/modules/system/system.service";
import { TaskService } from "@repo/core/modules/task/task.service";
import { WorktreeService } from "@repo/core/modules/worktree/worktree.service";
import { FakeSystemAdapter } from "@repo/core/test-utils/fake-adapters";
import { queriesOn } from "@repo/core/test-utils/query-count";
import {
  bootScripts,
  type ScriptBed,
  scriptTaskId,
  seedFlowRun,
} from "@repo/core/test-utils/script-testing";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const TASKS = [1, 2, 3, 4, 5];

describe("LoadContextService", () => {
  let bed: ScriptBed;
  let contexts: LoadContextService;

  beforeEach(async () => {
    bed = await bootScripts();
    contexts = new LoadContextService(
      bed.module.get(TaskService),
      bed.module.get(WorktreeService),
      bed.module.get(SessionService),
      new SystemService(new FakeSystemAdapter()),
      bed.module.get(PortService),
    );
    for (const index of TASKS) {
      await bed.createTask({ index, title: `Task ${String(index)}` });
    }
    await worktreesMade();
  });

  afterEach(async () => {
    await bed.module.close();
  });

  async function worktreesMade(): Promise<void> {
    const worktrees = bed.module.get(WorktreeService);
    await vi.waitFor(async () => {
      const places = await worktrees.placesOf(TASKS.map(scriptTaskId));
      expect(places.size).toBe(TASKS.length);
    });
  }

  async function laneOf(
    index: number,
  ): Promise<{ laneId: string; path: string }> {
    const taskId = scriptTaskId(index);
    const runId = `run-${String(index)}`;
    await seedFlowRun(bed.module, { runId, taskId });
    const [lane] = await bed.module.get(WorktreeService).addLanes([
      {
        state: [],
        parentSeq: 0,
        taskId,
        runId,
        seq: 1,
        name: "parts-api",
        commit: "HEAD",
      },
    ]);
    if (lane === undefined) throw new Error("the lane was not added");
    return lane.place;
  }

  it("asks the worktrees and the ports once for all the tasks that are on", async () => {
    let read = 0;
    const work = async () => {
      read = (await contexts.refresh()).tasks.length;
    };

    await expect(queriesOn("worktree", work)).resolves.toHaveLength(1);
    await expect(queriesOn("port_range", work)).resolves.toHaveLength(1);
    expect(read).toBe(TASKS.length);
  });

  it("gives the tasks that are on with their worktree and their ports, and leaves out the one that is off", async () => {
    const range = await bed.module.get(PortService).claim(scriptTaskId(3));
    await bed.turnTask({ index: 2, state: "off" });

    const { tasks } = await contexts.refresh();

    const place = await bed.module
      .get(WorktreeService)
      .placeOf(scriptTaskId(3));
    expect(new Set(tasks.map(({ taskId }) => taskId))).toEqual(
      new Set([1, 3, 4, 5].map((index) => scriptTaskId(index))),
    );
    expect(
      tasks.find(({ taskId }) => taskId === scriptTaskId(3)),
    ).toMatchObject({
      repoId: place?.repoId,
      worktreePath: place?.path,
      ports: range,
    });
    expect(
      tasks.find(({ taskId }) => taskId === scriptTaskId(1))?.ports,
    ).toBeNull();
  });

  it("gives the lane worktrees of the tasks that are on, with their own ports, and leaves out those of the one that is off", async () => {
    const lane = await laneOf(1);
    const withoutPorts = await laneOf(3);
    await laneOf(2);
    const range = await bed.module.get(PortService).claimLane(lane.laneId);
    await bed.turnTask({ index: 2, state: "off" });

    const { lanes } = await contexts.refresh();

    expect(lanes).toHaveLength(2);
    expect(lanes).toEqual(
      expect.arrayContaining([
        { taskId: scriptTaskId(1), worktreePath: lane.path, ports: range },
        {
          taskId: scriptTaskId(3),
          worktreePath: withoutPorts.path,
          ports: null,
        },
      ]),
    );
  });

  it("asks the lanes and their ports once for all the tasks", async () => {
    await laneOf(1);
    await laneOf(3);
    let read = 0;
    const work = async () => {
      read = (await contexts.refresh()).lanes.length;
    };

    await expect(queriesOn("lane_worktree", work)).resolves.toHaveLength(1);
    await expect(queriesOn("port_range", work)).resolves.toHaveLength(2);
    expect(read).toBe(2);
  });
});
