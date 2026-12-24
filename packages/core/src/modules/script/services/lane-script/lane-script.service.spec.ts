import { PortService } from "@repo/core/modules/port/port.service";
import { ProcessService } from "@repo/core/modules/process/process.service";
import { LaneScriptService } from "@repo/core/modules/script/services/lane-script/lane-script.service";
import { TrustService } from "@repo/core/modules/trust/trust.service";
import {
  type LanePlace,
  WorktreeService,
} from "@repo/core/modules/worktree/worktree.service";
import {
  bootScripts,
  SCRIPT_TEST_ROOT,
  type ScriptBed,
  scriptTaskId,
  seedFlowRun,
} from "@repo/core/test-utils/script-testing";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const LAUNCH = "#!/bin/sh\nserve &\n";
const TEARDOWN = "#!/bin/sh\ndocker compose down\n";
const TASK = scriptTaskId(1);
const RUN = "0190a3c2-7b1e-7c00-8000-0000000000f1";
const PASSED = { code: 0, signal: null, error: null };

describe("LaneScriptService", () => {
  let bed: ScriptBed;
  let lane: LanePlace;
  let repoId: string;

  beforeEach(async () => {
    bed = await bootScripts();
    await bed.createTask({ index: 1, title: "Split the parts" });
    const worktrees = bed.module.get(WorktreeService);
    repoId = await vi.waitFor(async () => {
      const place = await worktrees.repoPlaceOf(TASK);
      if (place === null) {
        throw new Error("the task's worktree is not ready");
      }
      return place.repoId;
    });
    await seedFlowRun(bed.module, { runId: RUN, taskId: TASK });
    const [added] = await worktrees.addLanes([
      {
        taskId: TASK,
        runId: RUN,
        seq: 2,
        parentSeq: 0,
        name: "parts-api",
        commit: "HEAD",
        state: [],
      },
    ]);
    if (added === undefined || added.failure !== null) {
      throw new Error("the lane worktree was not made");
    }
    lane = added.place;
    bed.scripts.write(bed.launchOf(lane.path), LAUNCH);
    const trust = bed.module.get(TrustService);
    await trust.approve({
      root: SCRIPT_TEST_ROOT,
      script: "launch",
      content: LAUNCH,
      fingerprint: trust.fingerprintOf(LAUNCH),
    });
  });

  afterEach(async () => {
    vi.restoreAllMocks();
    await bed.module.close();
  });

  function startedInLane(): number {
    return bed.processes.spawned.filter(({ cwd }) => cwd === lane.path).length;
  }

  function launched(): Promise<void> {
    return bed.module.get(LaneScriptService).launched(lane, repoId);
  }

  async function launchWithServer(serverPid: number): Promise<void> {
    const start = vi.spyOn(bed.module.get(ProcessService), "start");
    const launching = launched();
    await vi.waitFor(() => {
      expect(start).toHaveBeenCalled();
    });
    const started = start.mock.results[0];
    if (started === undefined) {
      throw new Error("the lane's launch did not start");
    }
    const { pid } = await started.value;
    start.mockRestore();
    bed.processes.addRow({ pid: serverPid, ppid: pid, pgid: pid });
    bed.processes.exit(pid, PASSED);
    await launching;
  }

  function runs(pid: number): boolean {
    return bed.processes.rows.some((row) => row.pid === pid);
  }

  it("stops the servers a lane's launch left when the task turns off, and launches the lane again when it next plays", async () => {
    await launchWithServer(7001);
    expect(runs(7001)).toBe(true);

    await bed.turnTask({ index: 1, state: "off" });

    await vi.waitFor(() => {
      expect(runs(7001)).toBe(false);
    });
    await bed.turnTask({ index: 1, state: "on" });
    await launchWithServer(7002);
    expect(startedInLane()).toBe(2);
  });

  it("lets a lane's teardown under way end when the task stops, then removes the lane", async () => {
    bed.scripts.write(`${lane.path}/.verdikt/teardown.sh`, TEARDOWN);
    const trust = bed.module.get(TrustService);
    await trust.approve({
      root: SCRIPT_TEST_ROOT,
      script: "teardown",
      content: TEARDOWN,
      fingerprint: trust.fingerprintOf(TEARDOWN),
    });
    await launchWithServer(7001);
    const known = new Set(bed.processes.rows.map(({ pid }) => pid));
    const worktrees = bed.module.get(WorktreeService);
    const removing = worktrees.removeLanes([lane.laneId]);
    const pid = await vi.waitFor(() => {
      const row = bed.processes.rows.find((one) => !known.has(one.pid));
      if (row === undefined) {
        throw new Error("the lane's teardown did not start");
      }
      return row.pid;
    });

    await bed.service.stop(TASK);

    expect(runs(pid)).toBe(true);
    await expect(worktrees.lanesOfTask(TASK)).resolves.toHaveLength(1);
    bed.processes.exit(pid, PASSED);
    await removing;
    expect(runs(7001)).toBe(false);
    await expect(worktrees.lanesOfTask(TASK)).resolves.toHaveLength(0);
  });

  it("starts no launch in a lane of a task that is off, and starts it once the task is on again", async () => {
    await bed.turnTask({ index: 1, state: "off" });
    await bed.service.stop(TASK);

    const launching = launched();
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(startedInLane()).toBe(0);
    await launching;

    await bed.turnTask({ index: 1, state: "on" });
    await launchWithServer(7001);
    expect(startedInLane()).toBe(1);
  });

  it("starts no launch in a lane removed while its trust is checked, and leaves it no port range", async () => {
    const trust = bed.module.get(TrustService);
    const check = trust.check.bind(trust);
    const gate = Promise.withResolvers<void>();
    const asked = vi.spyOn(trust, "check").mockImplementationOnce(async (q) => {
      await gate.promise;
      return check(q);
    });
    const launching = launched();
    await vi.waitFor(() => {
      expect(asked).toHaveBeenCalled();
    });

    const removing = bed.module.get(WorktreeService).removeLanes([lane.laneId]);
    await new Promise((resolve) => setTimeout(resolve, 20));
    gate.resolve();
    await vi.waitFor(async () => {
      expect(
        await bed.module.get(WorktreeService).lanesOfTask(TASK),
      ).toHaveLength(0);
    });
    for (const { pid } of bed.processes.rows.slice(1)) {
      bed.processes.exit(pid, PASSED);
    }
    await Promise.all([launching, removing]);

    expect(startedInLane()).toBe(0);
    await expect(
      bed.module.get(PortService).findLane(lane.laneId),
    ).resolves.toBeNull();
  });
});
