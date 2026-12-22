import { ofType } from "@nestjs/cqrs";
import { ProcessService } from "@repo/core/modules/process/process.service";
import type { ScriptRunResponseDto } from "@repo/core/modules/script/mappers/script-run.response.dto";
import type { ScriptName } from "@repo/core/modules/script/script.config";
import { ScriptRunnerService } from "@repo/core/modules/script/services/script-runner/script-runner.service";
import { ScriptViewService } from "@repo/core/modules/script/services/script-view/script-view.service";
import { ScriptWatchService } from "@repo/core/modules/script/services/script-watch/script-watch.service";
import { TaskStateChangedEvent } from "@repo/core/modules/task/domain/task/task-state-changed.event";
import {
  SCRIPT_TEST_WORKTREES,
  scriptTaskId,
} from "@repo/core/test-utils/script-testing";
import {
  bootTaskTerminals,
  type TaskTerminalBed,
} from "@repo/core/test-utils/terminal-testing";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const LAUNCH = "#!/bin/sh\npnpm dev &\n";
const TEARDOWN = "#!/bin/sh\ndocker compose down\n";
const FIRST_PID = 5000;
const WORKTREE = `${SCRIPT_TEST_WORKTREES}/fix-the-login`;
const TASK = scriptTaskId(1);

describe("ScriptTurnService", () => {
  let bed: TaskTerminalBed;

  beforeEach(async () => {
    bed = await bootTaskTerminals();
  });

  afterEach(async () => {
    await bed.terminals.closeAll();
    await bed.module.close();
  });

  function viewOf(script: ScriptName): Promise<ScriptRunResponseDto> {
    return bed.module.get(ScriptViewService).view(TASK, script);
  }

  async function settled(
    script: ScriptName,
    statuses: string[],
  ): Promise<ScriptRunResponseDto> {
    let view: ScriptRunResponseDto | null = null;
    await vi.waitFor(async () => {
      view = await viewOf(script);
      expect(statuses).toContain(view.state.status);
    });
    if (view === null) throw new Error("no view was read");
    return view;
  }

  async function readyTask(): Promise<ScriptRunResponseDto> {
    await bed.createTask({ index: 1, title: "Fix the login" });
    return settled("launch", ["waiting", "absent"]);
  }

  function turnOff(): Promise<void> {
    return bed.turnTask({ index: 1, state: "off" });
  }

  async function approve(script: ScriptName): Promise<ScriptRunResponseDto> {
    const asked = await viewOf(script);
    return bed.service.approve({
      taskId: TASK,
      script,
      fingerprint: asked.state.question?.fingerprint ?? "",
    });
  }

  function rowsOf(): number[] {
    return bed.processes.rows.map((row) => row.pid);
  }

  it("holds teardown as starting before the command returns, so the page reads it fresh", async () => {
    await readyTask();
    const watch = bed.module.get(ScriptWatchService);
    const seen: (string | null)[] = [];
    bed.events.pipe(ofType(TaskStateChangedEvent)).subscribe((event) => {
      seen.push(watch.status(`${event.taskId}:teardown`));
    });

    await turnOff();

    expect(seen).toEqual(["starting"]);
    await settled("teardown", ["absent"]);
  });

  it("stops the launch under way and the shell, then asks before a new teardown.sh runs", async () => {
    bed.scripts.write(bed.launchOf(WORKTREE), LAUNCH);
    bed.scripts.write(`${WORKTREE}/.verdikt/teardown.sh`, TEARDOWN);
    await readyTask();
    await approve("launch");
    const shell = await bed.module.get(ProcessService).start({
      owner: { kind: "worktree", id: TASK },
      command: "zsh",
      args: ["-l"],
      cwd: WORKTREE,
    });

    await turnOff();
    const asked = await settled("teardown", ["waiting"]);

    await expect(shell.exited).resolves.toMatchObject({ signal: "SIGTERM" });
    await expect(viewOf("launch")).resolves.toMatchObject({
      state: { status: "failed", end: { failure: "stopped" } },
    });
    expect(asked.state.question).toMatchObject({
      kind: "new",
      content: TEARDOWN,
    });
    expect(bed.processes.spawned).toHaveLength(2);
  });

  it("stops what a passed launch left, then runs the approved teardown with the task's port, and reaps what teardown leaves", async () => {
    bed.scripts.write(bed.launchOf(WORKTREE), LAUNCH);
    bed.scripts.write(`${WORKTREE}/.verdikt/teardown.sh`, TEARDOWN);
    await readyTask();
    await approve("launch");
    bed.processes.addRow({ pid: 7000, ppid: FIRST_PID, pgid: FIRST_PID });
    bed.processes.exit(FIRST_PID, { code: 0, signal: null, error: null });
    const passed = await settled("launch", ["passed"]);

    await turnOff();
    await settled("teardown", ["waiting"]);
    const running = await approve("teardown");
    bed.processes.addRow({
      pid: 7001,
      ppid: FIRST_PID + 1,
      pgid: FIRST_PID + 1,
    });
    bed.processes.exit(FIRST_PID + 1, { code: 0, signal: null, error: null });
    await settled("teardown", ["passed"]);

    expect(passed.port).toBe(4300);
    expect(running.state.status).toBe("running");
    expect(running.port).toBe(4300);
    expect(bed.processes.spawned[1]).toMatchObject({
      args: [".verdikt/teardown.sh"],
      cwd: WORKTREE,
      env: expect.objectContaining({ VERDIKT_PORT: "4300" }),
    });
    await vi.waitFor(() => {
      expect(rowsOf()).not.toContain(7001);
    });
    expect(rowsOf()).not.toContain(7000);
  });

  it("finds no teardown.sh in a task that never ran any script, and runs nothing", async () => {
    await readyTask();

    await turnOff();
    const absent = await settled("teardown", ["absent"]);

    expect(absent.port).toBeNull();
    expect(bed.processes.spawned).toEqual([]);
  });

  it("fails teardown as not prepared when it cannot be read, and the command still succeeds", async () => {
    await readyTask();
    vi.spyOn(bed.scripts, "read").mockRejectedValueOnce(
      new Error("disk unplugged"),
    );

    await expect(turnOff()).resolves.toBeUndefined();
    const failed = await settled("teardown", ["failed"]);

    expect(failed.state.end?.failure).toBe("prepare");
    expect(bed.processes.spawned).toEqual([]);
  });

  it("frees the held teardown of a turn that fails, and still applies the turn queued behind it", async () => {
    await readyTask();
    const runner = bed.module.get(ScriptRunnerService);
    const stop = runner.stop.bind(runner);
    const failing = Promise.withResolvers<void>();
    const stops = vi
      .spyOn(runner, "stop")
      .mockImplementationOnce(() => failing.promise)
      .mockImplementation(stop);

    await turnOff();
    await bed.turnTask({ index: 1, state: "on" });
    await turnOff();
    failing.reject(new Error("the process table could not be read"));

    await settled("teardown", ["absent"]);
    expect(stops).toHaveBeenCalledTimes(2);
    await vi.waitFor(() => {
      expect(
        bed.module.get(ScriptWatchService).status(`${TASK}:teardown`),
      ).toBeNull();
    });
  });

  function turnOn(): Promise<void> {
    return bed.turnTask({ index: 1, state: "on" });
  }

  it("holds launch as starting before the command returns, then runs it again with the task's port", async () => {
    bed.scripts.write(bed.launchOf(WORKTREE), LAUNCH);
    await readyTask();
    await approve("launch");
    bed.processes.exit(FIRST_PID, { code: 0, signal: null, error: null });
    const passed = await settled("launch", ["passed"]);
    await turnOff();
    await settled("teardown", ["absent"]);
    const watch = bed.module.get(ScriptWatchService);
    const seen: (string | null)[] = [];
    bed.events.pipe(ofType(TaskStateChangedEvent)).subscribe((event) => {
      seen.push(watch.status(`${event.taskId}:launch`));
    });

    await turnOn();

    expect(seen).toEqual(["starting"]);
    await expect(viewOf("launch")).resolves.toMatchObject({
      state: { status: "starting" },
    });
    await settled("launch", ["running"]);
    expect(passed.port).toBe(4300);
    expect(bed.processes.spawned).toHaveLength(2);
    expect(bed.processes.spawned[1]).toMatchObject({
      args: [".verdikt/launch.sh"],
      cwd: WORKTREE,
      env: expect.objectContaining({ VERDIKT_PORT: "4300" }),
    });
  });

  it("asks again when launch.sh changed since it was trusted, and runs nothing", async () => {
    bed.scripts.write(bed.launchOf(WORKTREE), LAUNCH);
    await readyTask();
    await approve("launch");
    bed.processes.exit(FIRST_PID, { code: 0, signal: null, error: null });
    await settled("launch", ["passed"]);
    await turnOff();
    await settled("teardown", ["absent"]);
    const changed = `${LAUNCH}docker compose up -d\n`;
    bed.scripts.write(bed.launchOf(WORKTREE), changed);

    await turnOn();
    const asked = await settled("launch", ["waiting"]);

    expect(asked.state.question).toMatchObject({
      kind: "changed",
      content: changed,
    });
    expect(bed.processes.spawned).toHaveLength(1);
  });

  it("brings back the question of a launch that was waiting for trust when the task turned off", async () => {
    bed.scripts.write(bed.launchOf(WORKTREE), LAUNCH);
    await readyTask();
    await turnOff();
    await settled("teardown", ["absent"]);

    await turnOn();
    const asked = await settled("launch", ["waiting"]);

    expect(asked.state.question).toMatchObject({ kind: "first" });
    expect(bed.processes.spawned).toEqual([]);
  });

  function signalled(index: number): boolean {
    return bed.processes.signals.some(
      ({ target, signal }) =>
        "pgid" in target &&
        target.pgid === FIRST_PID + index &&
        signal === "SIGTERM",
    );
  }

  async function passedLaunch(): Promise<void> {
    bed.scripts.write(bed.launchOf(WORKTREE), LAUNCH);
    await readyTask();
    await approve("launch");
    bed.processes.exit(FIRST_PID, { code: 0, signal: null, error: null });
    await settled("launch", ["passed"]);
  }

  it("starts launch only once the teardown under way has ended, and refuses the shell meanwhile", async () => {
    bed.scripts.write(`${WORKTREE}/.verdikt/teardown.sh`, TEARDOWN);
    await readyTask();
    await turnOff();
    await settled("teardown", ["waiting"]);
    await approve("teardown");

    await turnOn();

    expect(bed.module.get(ScriptWatchService).status(`${TASK}:launch`)).toBe(
      "starting",
    );
    await expect(
      bed.service.shellPlace({ taskId: TASK, laneId: null }),
    ).rejects.toMatchObject({
      code: "SCRIPT.LAUNCH_NOT_PASSED",
    });
    bed.processes.exit(FIRST_PID, { code: 0, signal: null, error: null });
    await settled("teardown", ["passed"]);
    await settled("launch", ["absent"]);
    await expect(
      bed.service.shellPlace({ taskId: TASK, laneId: null }),
    ).resolves.toMatchObject({
      cwd: WORKTREE,
    });
  });

  it("stops a launch under way when the task turns off again, then runs teardown", async () => {
    await passedLaunch();
    await turnOff();
    await settled("teardown", ["absent"]);
    await turnOn();
    await settled("launch", ["running"]);

    await turnOff();
    await settled("teardown", ["absent"]);

    expect(signalled(1)).toBe(true);
    await expect(viewOf("launch")).resolves.toMatchObject({
      state: { status: "failed", end: { failure: "stopped" } },
    });
  });

  it("runs launch for an on, off and on in a row, so the task does not end on with a stopped launch", async () => {
    await passedLaunch();
    await turnOff();
    await settled("teardown", ["absent"]);

    await turnOn();
    await turnOff();
    await turnOn();

    await vi.waitFor(async () => {
      const last = bed.processes.spawned.length - 1;
      expect(last).toBeGreaterThan(0);
      expect(bed.processes.spawned[last]?.args).toEqual([".verdikt/launch.sh"]);
      expect(signalled(last)).toBe(false);
      for (let index = 1; index < last; index += 1) {
        expect(signalled(index)).toBe(true);
      }
      await expect(viewOf("launch")).resolves.toMatchObject({
        state: { status: "running" },
      });
    });
  });

  it("launches nothing for an off, on and off in a row, and runs teardown for the last off", async () => {
    bed.scripts.write(`${WORKTREE}/.verdikt/teardown.sh`, TEARDOWN);
    await passedLaunch();
    await turnOff();
    await settled("teardown", ["waiting"]);
    await approve("teardown");
    bed.processes.exit(FIRST_PID + 1, { code: 0, signal: null, error: null });
    await settled("teardown", ["passed"]);
    await turnOn();
    await settled("launch", ["running"]);
    bed.processes.exit(FIRST_PID + 2, { code: 0, signal: null, error: null });
    await settled("launch", ["passed"]);

    await turnOff();
    await turnOn();
    await turnOff();
    await vi.waitFor(() => {
      expect(bed.processes.spawned).toHaveLength(5);
    });
    expect(signalled(3)).toBe(true);
    bed.processes.exit(FIRST_PID + 4, { code: 0, signal: null, error: null });
    await settled("teardown", ["passed"]);

    expect(bed.processes.spawned.map((spawned) => spawned.args)).toEqual([
      [".verdikt/launch.sh"],
      [".verdikt/teardown.sh"],
      [".verdikt/launch.sh"],
      [".verdikt/teardown.sh"],
      [".verdikt/teardown.sh"],
    ]);
    await expect(viewOf("launch")).resolves.toMatchObject({
      state: { status: "passed" },
    });
    expect(
      bed.module.get(ScriptWatchService).status(`${TASK}:launch`),
    ).toBeNull();
  });

  it("lets an off overtake an on stuck behind a teardown that never ends: the off stops it and frees launch", async () => {
    bed.scripts.write(`${WORKTREE}/.verdikt/teardown.sh`, TEARDOWN);
    await readyTask();
    await turnOff();
    await settled("teardown", ["waiting"]);
    await approve("teardown");
    const runner = bed.module.get(ScriptRunnerService);
    const stops = vi.spyOn(runner, "stop");
    const watch = bed.module.get(ScriptWatchService);

    await turnOn();
    expect(watch.status(`${TASK}:launch`)).toBe("starting");
    await turnOff();

    await vi.waitFor(() => {
      expect(stops).toHaveBeenCalledTimes(1);
      expect(signalled(0)).toBe(true);
      expect(watch.status(`${TASK}:launch`)).toBeNull();
    });
    await vi.waitFor(() => {
      expect(bed.processes.spawned).toHaveLength(2);
    });
    bed.processes.exit(FIRST_PID + 1, { code: 0, signal: null, error: null });
    await settled("teardown", ["passed"]);
    expect(bed.processes.spawned.map((spawned) => spawned.args)).toEqual([
      [".verdikt/teardown.sh"],
      [".verdikt/teardown.sh"],
    ]);
    expect(watch.status(`${TASK}:launch`)).toBeNull();
  });

  it("runs nothing for a task whose worktree is not ready", async () => {
    bed.git.removeRepository("/code/platform");
    await bed.createTask({ index: 1, title: "Fix the login" });

    await turnOff();

    await vi.waitFor(() => {
      expect(
        bed.module.get(ScriptWatchService).status(`${TASK}:teardown`),
      ).toBeNull();
    });
    await expect(
      bed.module.get(ScriptViewService).knownRunOf(`${TASK}:teardown`),
    ).resolves.toBeNull();
    expect(bed.processes.spawned).toEqual([]);
  });
});
