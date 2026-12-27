import type { ScriptRunResponseDto } from "@repo/core/modules/script/mappers/script-run.response.dto";
import { LaunchWaitService } from "@repo/core/modules/script/services/launch-wait/launch-wait.service";
import { ScriptViewService } from "@repo/core/modules/script/services/script-view/script-view.service";
import { ScriptWatchService } from "@repo/core/modules/script/services/script-watch/script-watch.service";
import {
  SCRIPT_TEST_WORKTREES,
  scriptTaskId,
} from "@repo/core/test-utils/script-testing";
import {
  bootTaskTerminals,
  pause,
  type TaskTerminalBed,
} from "@repo/core/test-utils/terminal-testing";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const LAUNCH = "#!/bin/sh\npnpm dev &\n";
const FIRST_PID = 5000;
const WORKTREE = `${SCRIPT_TEST_WORKTREES}/fix-the-login`;
const TASK = scriptTaskId(1);
const EXITED = { code: 0, signal: null, error: null };

function track(end: Promise<string>): { value: string | null } {
  const seen: { value: string | null } = { value: null };
  void end.then((value) => {
    seen.value = value;
  });
  return seen;
}

describe("LaunchWaitService", () => {
  let bed: TaskTerminalBed;

  beforeEach(async () => {
    bed = await bootTaskTerminals();
  });

  afterEach(async () => {
    await bed.terminals.closeAll();
    await bed.module.close();
  });

  function viewOf(): Promise<ScriptRunResponseDto> {
    return bed.module.get(ScriptViewService).view(TASK, "launch");
  }

  async function settled(statuses: string[]): Promise<void> {
    await vi.waitFor(async () => {
      expect(statuses).toContain((await viewOf()).state.status);
    });
  }

  function turn(state: "on" | "off"): Promise<void> {
    return bed.turnTask({ index: 1, state });
  }

  async function approve(): Promise<void> {
    const asked = await viewOf();
    await bed.service.approve({
      taskId: TASK,
      script: "launch",
      fingerprint: asked.state.question?.fingerprint ?? "",
    });
  }

  function ended(
    start: () => Promise<unknown> = () => Promise.resolve(),
    signal = new AbortController().signal,
  ): Promise<string> {
    return bed.module.get(LaunchWaitService).ended(TASK, {
      signal,
      start: async () => {
        await start();
      },
    });
  }

  function runLaunch(): Promise<unknown> {
    return bed.service.run(TASK, "launch");
  }

  async function askingTask(): Promise<void> {
    bed.scripts.write(bed.launchOf(WORKTREE), LAUNCH);
    await bed.createTask({ index: 1, title: "Fix the login" });
    await settled(["waiting"]);
  }

  it("answers passed once an approved launch passes", async () => {
    await askingTask();
    await approve();
    const end = ended();
    bed.processes.exit(FIRST_PID, EXITED);

    await expect(end).resolves.toBe("passed");
  });

  it("answers absent for a worktree without launch.sh", async () => {
    await bed.createTask({ index: 1, title: "Fix the login" });
    await settled(["absent"]);

    await expect(ended(runLaunch)).resolves.toBe("absent");
  });

  it("waits while launch asks, without reading in a loop, and answers passed once approved", async () => {
    await askingTask();
    const views = vi.spyOn(bed.module.get(ScriptViewService), "watchRun");
    const seen = track(ended());

    await pause(30);
    expect(seen.value).toBeNull();
    expect(views).toHaveBeenCalledTimes(1);

    await approve();
    bed.processes.exit(FIRST_PID, EXITED);

    await vi.waitFor(() => {
      expect(seen.value).toBe("passed");
    });
    expect(bed.processes.spawned).toHaveLength(1);
  });

  it("waits past a decline and a run again, and answers passed", async () => {
    await askingTask();
    const seen = track(ended());

    await bed.service.decline({ taskId: TASK, script: "launch" });
    await pause(10);
    expect(seen.value).toBeNull();

    await bed.service.run(TASK, "launch");
    await approve();
    bed.processes.exit(FIRST_PID, EXITED);

    await vi.waitFor(() => {
      expect(seen.value).toBe("passed");
    });
  });

  it("settles in a worktree once the user declines launch.sh, and stops waiting on its signal", async () => {
    await askingTask();
    const waits = bed.module.get(LaunchWaitService);
    const settles = () =>
      track(
        waits
          .settledInWorktree(TASK, new AbortController().signal)
          .then(() => "settled"),
      );
    const declined = settles();
    await pause(30);
    expect(declined.value).toBeNull();

    await bed.service.decline({ taskId: TASK, script: "launch" });
    await vi.waitFor(() => {
      expect(declined.value).toBe("settled");
    });
    await expect(
      waits.settledInWorktree(TASK, AbortSignal.abort(new Error("gone"))),
    ).rejects.toThrow("gone");
  });

  it("answers off when the task turns off while launch asks", async () => {
    await askingTask();
    const seen = track(ended());
    await pause(10);

    await turn("off");

    await vi.waitFor(() => {
      expect(seen.value).toBe("off");
    });
  });

  it("answers off when a turn off overtakes the turn on", async () => {
    await askingTask();
    await approve();
    bed.processes.exit(FIRST_PID, EXITED);
    await settled(["passed"]);
    await turn("off");
    await settled(["failed", "passed"]);

    await turn("on");
    const end = ended();
    await turn("off");

    await expect(end).resolves.toBe("off");
  });

  it("answers the launch its start runs, not the launch that passed before", async () => {
    await askingTask();
    await approve();
    bed.processes.exit(FIRST_PID, EXITED);
    await settled(["passed"]);
    const later = Promise.withResolvers<void>();

    const seen = track(
      ended(() => {
        void later.promise.then(runLaunch);
        return Promise.resolve();
      }),
    );
    await pause(30);
    expect(seen.value).toBeNull();

    later.resolve();
    await vi.waitFor(() => {
      expect(bed.processes.spawned).toHaveLength(2);
    });
    expect(seen.value).toBeNull();
    bed.processes.exit(FIRST_PID + 1, EXITED);

    await vi.waitFor(() => {
      expect(seen.value).toBe("passed");
    });
  });

  it("settles when its signal aborts, and keeps no waiter on launch or teardown", async () => {
    await askingTask();
    const stop = new AbortController();
    const end = ended(undefined, stop.signal);
    await pause(10);

    stop.abort();

    await expect(end).rejects.toThrow("This operation was aborted");
    expect(Reflect.get(bed.module.get(ScriptWatchService), "opening")).toEqual(
      new Map(),
    );
  });
});
