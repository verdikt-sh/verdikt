import { LoadContextService } from "@repo/core/modules/load/services/load-context/load-context.service";
import type { PortService } from "@repo/core/modules/port/port.service";
import type { SessionService } from "@repo/core/modules/session/session.service";
import type { SystemService } from "@repo/core/modules/system/system.service";
import type { TaskService } from "@repo/core/modules/task/task.service";
import type { WorktreeService } from "@repo/core/modules/worktree/worktree.service";
import { describe, expect, it } from "vitest";

const PORTS = { base: 4300, size: 10 };
const LANE_PORTS = { base: 4310, size: 10 };

function contexts(): LoadContextService {
  const tasks = {
    summaries: () =>
      Promise.resolve([
        { taskId: "task-a", branch: "ada/a", state: "on", archived: false },
        { taskId: "task-off", branch: null, state: "off", archived: false },
      ]),
  };
  const worktrees = {
    repoPlaceOf: (taskId: string) =>
      Promise.resolve({ path: `/work/${taskId}`, repoId: "repo-1" }),
    lanesOfTask: (taskId: string) =>
      Promise.resolve([
        { laneId: `${taskId}-lane`, path: `/work/${taskId}.lanes/run/api` },
      ]),
  };
  const ports = {
    find: () => Promise.resolve(PORTS),
    findLane: () => Promise.resolve(LANE_PORTS),
  };
  const sessions = { forTasks: () => Promise.resolve(new Map()) };
  const system = { parentPid: () => 100 };
  return new LoadContextService(
    tasks as unknown as TaskService,
    worktrees as unknown as WorktreeService,
    sessions as unknown as SessionService,
    system as unknown as SystemService,
    ports as unknown as PortService,
  );
}

describe("LoadContextService", () => {
  it("gives the lane worktrees of the tasks that are on, with their own ports", async () => {
    const { tasks, lanes } = await contexts().refresh();

    expect(tasks.map(({ taskId }) => taskId)).toEqual(["task-a"]);
    expect(lanes).toEqual([
      {
        taskId: "task-a",
        worktreePath: "/work/task-a.lanes/run/api",
        ports: LANE_PORTS,
      },
    ]);
  });
});
