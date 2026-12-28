import { setTimeout as sleep } from "node:timers/promises";
import { MessageChannel } from "node:worker_threads";

import { QueryBus } from "@nestjs/cqrs";
import { ArgumentInvalidException } from "@repo/core/libs/exceptions/exception";
import { PortService } from "@repo/core/modules/port/port.service";
import { ProcessService } from "@repo/core/modules/process/process.service";
import { SessionTurnedOnEvent } from "@repo/core/modules/session/domain/session/session-turned-on.event";
import { SessionService } from "@repo/core/modules/session/session.service";
import { LAST_RESORT_SHELLS } from "@repo/core/modules/shell-environment/shell-environment.service";
import { TaskService } from "@repo/core/modules/task/task.service";
import type { FakeForegroundCommandAdapter } from "@repo/core/modules/terminal/adapters/foreground-command/fake-foreground-command.adapter";
import { FOREGROUND_COMMAND_PORT } from "@repo/core/modules/terminal/adapters/foreground-command/foreground-command.port";
import { OpenTerminalCommand } from "@repo/core/modules/terminal/commands/open-terminal/open-terminal.command";
import { TerminalGoneException } from "@repo/core/modules/terminal/domain/terminal/terminal.exceptions";
import { ListForegroundCommandsQuery } from "@repo/core/modules/terminal/queries/list-foreground-commands/list-foreground-commands.query";
import { WorktreeService } from "@repo/core/modules/worktree/worktree.service";
import {
  FakeShellEnvironmentAdapter,
  SHELL_ENVIRONMENT_PORT,
} from "@repo/core/test-utils/fake-adapters";
import { hostPlatform } from "@repo/core/test-utils/platform-testing";
import {
  SCRIPT_TEST_WORKTREES,
  scriptTaskId,
  seedFlowRun,
} from "@repo/core/test-utils/script-testing";
import {
  FAKE_CLAUDE,
  firstSessionIdOf,
  firstSessionOf,
} from "@repo/core/test-utils/task-creation-testing";
import {
  bootTaskTerminals,
  closeOf,
  framesOf,
  placeConversation,
  TERMINAL_SIZE as SIZE,
  type TaskTerminalBed,
} from "@repo/core/test-utils/terminal-testing";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const WORKTREE = `${SCRIPT_TEST_WORKTREES}/fix-the-login`;
const LANE_SESSION = "0193f5a0-7c1e-7a00-8000-00000000c0de";
const FIRST_PTY_PID = 8000;
const TURN_SETTLES_MS = 100;

describe("OpenTerminalCommandHandler", () => {
  let bed: TaskTerminalBed;
  let opened = 0;

  beforeEach(async () => {
    bed = await bootTaskTerminals();
  });

  afterEach(async () => {
    await bed.terminals.closeAll();
    await bed.module.close();
  });

  function shellEnvironment(): FakeShellEnvironmentAdapter {
    const shell = bed.module.get<symbol, unknown>(SHELL_ENVIRONMENT_PORT, {
      strict: false,
    });
    if (!(shell instanceof FakeShellEnvironmentAdapter)) {
      throw new TypeError("the bed does not run the fake shell environment");
    }
    return shell;
  }

  function offer(): {
    terminalId: string;
    page: MessageChannel["port1"];
  } {
    opened += 1;
    const terminalId = `terminal-${String(opened)}`;
    const { port1, port2 } = new MessageChannel();
    bed.terminals.offerTerminalPort(terminalId, port2);
    return { terminalId, page: port1 };
  }

  function open(
    terminalId: string,
    input: {
      program: "claude" | "shell";
      taskId: string | null;
      sessionId?: string | null;
    },
  ): Promise<void> {
    return bed.commands.execute(
      new OpenTerminalCommand({
        terminalId,
        cwd: "/elsewhere",
        ...SIZE,
        sessionId: null,
        ...input,
      }),
    );
  }

  async function readyTask(): Promise<string> {
    await bed.createTask({ index: 1, title: "Fix the login" });
    await vi.waitFor(async () => {
      const view = await bed.views.view(scriptTaskId(1), "launch");
      expect(view.state.status).toBe("absent");
    });
    return scriptTaskId(1);
  }

  it("refuses a shell that belongs to no task, and closes its port", async () => {
    const { terminalId, page } = offer();
    const side = closeOf(page);

    await expect(
      open(terminalId, { program: "shell", taskId: null }),
    ).rejects.toBeInstanceOf(ArgumentInvalidException);

    expect(bed.ptys.spawned).toEqual([]);
    await vi.waitFor(() => {
      expect(side.closed).toBe(true);
    });
  });

  it("names what runs in the open shells of a task, and nothing once they are closed", async () => {
    const taskId = await readyTask();
    const commands = bed.module.get<symbol, FakeForegroundCommandAdapter>(
      FOREGROUND_COMMAND_PORT,
      { strict: false },
    );
    const running = (id = taskId) =>
      bed.module
        .get(QueryBus)
        .execute(new ListForegroundCommandsQuery({ taskId: id }));
    const { terminalId } = offer();
    await open(terminalId, { program: "shell", taskId });
    await expect(running()).resolves.toEqual([]);

    commands.commands.set(FIRST_PTY_PID, "tail -f README.md");

    await expect(running()).resolves.toEqual(["tail -f README.md"]);
    await expect(running(scriptTaskId(2))).resolves.toEqual([]);

    vi.spyOn(commands, "of").mockRejectedValueOnce(new Error("no ps"));
    await expect(running()).resolves.toEqual([]);

    await bed.terminals.close({ terminalId });
    await expect(running()).resolves.toEqual([]);
  });

  it("opens a task's login shell in its worktree with its ports, whatever folder the page names", async () => {
    const taskId = await readyTask();
    const first = offer();
    const second = offer();

    await open(first.terminalId, { program: "shell", taskId });
    shellEnvironment().launchEnv.SHELL = "/bin/bash";
    await open(second.terminalId, { program: "shell", taskId });

    expect(bed.ptys.spawned.map((pty) => pty.input)).toEqual([
      expect.objectContaining({
        command: LAST_RESORT_SHELLS[hostPlatform()],
        args: ["-l"],
        cwd: WORKTREE,
        env: expect.objectContaining({ VERDIKT_PORT: "4300" }),
      }),
      expect.objectContaining({
        command: "/bin/bash",
        args: ["-l"],
        cwd: WORKTREE,
        env: expect.objectContaining({ VERDIKT_PORT: "4300" }),
      }),
    ]);
    first.page.close();
    second.page.close();
  });

  it("refuses a task's terminal until launch has passed, and keeps nothing of it", async () => {
    await bed.createTask({ index: 1, title: "Fix the login" });
    bed.scripts.write(bed.launchOf(WORKTREE), "#!/bin/sh\necho hi\n");
    await bed.service.run(scriptTaskId(1), "launch");
    const { terminalId, page } = offer();
    const side = closeOf(page);

    await expect(
      open(terminalId, { program: "shell", taskId: scriptTaskId(1) }),
    ).rejects.toMatchObject({ code: "SCRIPT.LAUNCH_NOT_PASSED" });

    expect(bed.ptys.spawned).toEqual([]);
    await vi.waitFor(() => {
      expect(side.closed).toBe(true);
    });
  });

  it("puts a task's terminal under its worktree, so stopping the task ends it and its page hears the end", async () => {
    const taskId = await readyTask();
    bed.processes.addRow({ pid: FIRST_PTY_PID });
    const { terminalId, page } = offer();
    const frames = framesOf(page);
    const side = closeOf(page);
    await open(terminalId, { program: "claude", taskId });

    await bed.service.stop(taskId);
    bed.ptys.spawned[0]?.exit({ code: null, signal: "SIGTERM", error: null });

    expect(bed.ptys.spawned[0]?.input.command).toBe("claude");
    expect(bed.processes.signals).toContainEqual({
      target: { pgid: FIRST_PTY_PID },
      signal: "SIGTERM",
    });
    await vi.waitFor(() => {
      expect(frames).toContainEqual({
        exit: { code: null, signal: "SIGTERM" },
      });
      expect(side.closed).toBe(true);
    });
    const again = new MessageChannel();
    bed.terminals.offerTerminalPort(terminalId, again.port2);
    expect(() => {
      bed.terminals.attach({ terminalId });
    }).toThrow(TerminalGoneException);
    again.port1.close();
  });

  function turnOff(): Promise<void> {
    return bed.turnTask({ index: 1, state: "off" });
  }

  it("refuses the shell of a task that is off, and keeps nothing of it", async () => {
    const taskId = await readyTask();
    await turnOff();
    const { terminalId, page } = offer();
    const side = closeOf(page);

    await expect(
      open(terminalId, { program: "shell", taskId }),
    ).rejects.toMatchObject({ code: "TASK.OFF" });

    expect(bed.ptys.spawned).toEqual([]);
    await vi.waitFor(() => {
      expect(side.closed).toBe(true);
    });
  });

  it("stops a shell that arrives after its task turned off, and refuses it", async () => {
    const taskId = await readyTask();
    const { runtime } = bed;
    const spawn = runtime.spawn.bind(runtime);
    const held = Promise.withResolvers<void>();
    const gate = Promise.withResolvers<void>();
    vi.spyOn(runtime, "spawn").mockImplementationOnce(async (input) => {
      held.resolve();
      await gate.promise;
      return spawn(input);
    });
    const { terminalId, page } = offer();
    const opening = open(terminalId, { program: "shell", taskId });
    await held.promise;

    await turnOff();
    bed.processes.addRow({ pid: FIRST_PTY_PID });
    gate.resolve();

    await expect(opening).rejects.toMatchObject({ code: "TASK.OFF" });
    expect(bed.logger.messages("info")).toContain(
      "terminal closed: its task no longer gives it a place",
    );
    expect(bed.processes.signals).toContainEqual({
      target: { pgid: FIRST_PTY_PID },
      signal: "SIGTERM",
    });
    const again = new MessageChannel();
    bed.terminals.offerTerminalPort(terminalId, again.port2);
    expect(() => {
      bed.terminals.attach({ terminalId });
    }).toThrow(TerminalGoneException);
    again.port1.close();
    page.close();
  });

  it("stops a shell that opened across a turn off and a turn on, while launch waits for teardown", async () => {
    const taskId = await readyTask();
    bed.scripts.write(`${WORKTREE}/.verdikt/teardown.sh`, "#!/bin/sh\n");
    await turnOff();
    await vi.waitFor(async () => {
      const view = await bed.views.view(taskId, "teardown");
      expect(view.state.status).toBe("waiting");
    });
    const asked = await bed.views.view(taskId, "teardown");
    await bed.service.approve({
      taskId,
      script: "teardown",
      fingerprint: asked.state.question?.fingerprint ?? "",
    });
    bed.processes.exit(5000, { code: 0, signal: null, error: null });
    await bed.turnTask({ index: 1, state: "on" });
    await vi.waitFor(async () => {
      const view = await bed.views.view(taskId, "launch");
      expect(view.state.status).toBe("absent");
    });
    const { runtime } = bed;
    const spawn = runtime.spawn.bind(runtime);
    const held = Promise.withResolvers<void>();
    const gate = Promise.withResolvers<void>();
    vi.spyOn(runtime, "spawn").mockImplementationOnce(async (input) => {
      held.resolve();
      await gate.promise;
      return spawn(input);
    });
    const { terminalId, page } = offer();
    const opening = open(terminalId, { program: "shell", taskId });
    await held.promise;

    await turnOff();
    await vi.waitFor(async () => {
      const view = await bed.views.view(taskId, "teardown");
      expect(view.state.status).toBe("running");
    });
    await bed.turnTask({ index: 1, state: "on" });
    bed.processes.addRow({ pid: FIRST_PTY_PID });
    gate.resolve();

    await expect(opening).rejects.toMatchObject({
      code: "SCRIPT.LAUNCH_NOT_PASSED",
    });
    expect(bed.processes.signals).toContainEqual({
      target: { pgid: FIRST_PTY_PID },
      signal: "SIGTERM",
    });
    page.close();
  });

  it("stops a shell whose place can no longer be read, and fails with the error itself", async () => {
    const taskId = await readyTask();
    const scripts = bed.service;
    const shellPlace = scripts.shellPlace.bind(scripts);
    const crash = new Error("the task table could not be read");
    vi.spyOn(scripts, "shellPlace")
      .mockImplementationOnce(shellPlace)
      .mockRejectedValueOnce(crash);
    const { terminalId, page } = offer();
    bed.processes.addRow({ pid: FIRST_PTY_PID });

    await expect(open(terminalId, { program: "shell", taskId })).rejects.toBe(
      crash,
    );

    expect(bed.processes.signals).toContainEqual({
      target: { pgid: FIRST_PTY_PID },
      signal: "SIGTERM",
    });
    expect(bed.logger.entries).toContainEqual(
      expect.objectContaining({
        level: "error",
        fields: expect.objectContaining({ terminalId, err: crash }),
      }),
    );
    expect(bed.logger.messages("info")).not.toContain(
      "terminal closed: its task no longer gives it a place",
    );
    page.close();
  });
  describe("for a session", () => {
    const sessionId = firstSessionIdOf(scriptTaskId(1));

    function openSession(terminalId: string, id = sessionId): Promise<void> {
      return open(terminalId, {
        program: "claude",
        taskId: null,
        sessionId: id,
      });
    }

    it("starts the session's claude in its task's worktree, under the session, with the arguments of its start", async () => {
      const taskId = await readyTask();
      const expected = await bed.module.get(SessionService).startOf(sessionId);
      const { terminalId } = offer();

      await openSession(terminalId);

      expect(bed.ptys.spawned[0]?.input).toMatchObject({
        command: FAKE_CLAUDE.path,
        args: expected.args,
        cwd: WORKTREE,
      });
      expect(
        bed.module
          .get(ProcessService)
          .isOwnerLive({ kind: "session", id: sessionId }),
      ).toBe(true);
      expect(expected.taskId).toBe(taskId);
    });

    it("starts the claude of a lane's session in the lane's worktree, on the lane's ports", async () => {
      const taskId = await readyTask();
      await seedFlowRun(bed.module, { runId: "run-1", taskId });
      const [lane] = await bed.module.get(WorktreeService).addLanes([
        {
          state: [],
          parentSeq: 0,
          taskId,
          runId: "run-1",
          seq: 1,
          name: "parts-api",
          commit: "HEAD",
        },
      ]);
      const laneId = lane?.place.laneId ?? "";
      await bed.module.get(SessionService).startStep(sessionId, {
        sessionId: LANE_SESSION,
        laneId,
        step: {
          seq: 1,
          title: null,
          prompt: "/implement the api",
          model: "opus",
          effort: "high",
          instruction: null,
          conversation: { kind: "new" },
          environment: {},
          agent: "claude",
        },
      });
      const { terminalId } = offer();

      await openSession(terminalId, LANE_SESSION);

      const range = await bed.module.get(PortService).findLane(laneId);
      expect(bed.ptys.spawned[0]?.input).toMatchObject({
        cwd: lane?.place.path,
        env: expect.objectContaining({ VERDIKT_PORT: String(range?.base) }),
      });
      expect(lane?.place.path).not.toBe(WORKTREE);
    });

    it("resumes the conversation on the next start, once the first went through", async () => {
      await readyTask();
      const first = await bed.module.get(SessionService).startOf(sessionId);
      const { terminalId } = offer();
      await openSession(terminalId);
      bed.ptys.spawned[0]?.exit({ code: 0, signal: null, error: null });
      await vi.waitFor(async () => {
        await expect(
          bed.module.get(SessionService).startOf(sessionId),
        ).rejects.toMatchObject({
          code: "SESSION.OFF",
        });
      });

      await bed.module.get(SessionService).turn(sessionId, "on");

      expect(
        (await bed.module.get(SessionService).startOf(sessionId)).args.slice(
          0,
          2,
        ),
      ).toEqual(["--resume", first.args[1]]);
    });

    it("refuses to resume a conversation Claude Code cleared once the session was turned on and no copy of which is kept, and turns the session off", async () => {
      const taskId = await readyTask();
      await openSession(offer().terminalId);
      bed.ptys.spawned[0]?.exit({ code: 0, signal: null, error: null });
      const sessions = bed.module.get(SessionService);
      await vi.waitFor(async () => {
        await expect(sessions.startOf(sessionId)).rejects.toMatchObject({
          code: "SESSION.OFF",
        });
      });
      await sessions.turn(sessionId, "on");
      await placeConversation(bed, {
        sessionId,
        file: "/home/fake/.claude/projects/-work/gone.jsonl",
      });

      await expect(openSession(offer().terminalId)).rejects.toMatchObject({
        code: "SESSION.CONVERSATION_NOT_FOUND",
      });

      expect(bed.ptys.spawned).toHaveLength(1);
      expect(
        (await sessions.forTasks([taskId])).get(taskId)?.[0],
      ).toMatchObject({
        state: "off",
        conversationMissing: true,
      });
    });

    it("refuses a second claude on a session whose claude still runs", async () => {
      await readyTask();
      await openSession(offer().terminalId);
      const { terminalId, page } = offer();
      const side = closeOf(page);

      await expect(openSession(terminalId)).rejects.toMatchObject({
        code: "SESSION.ALREADY_RUNNING",
      });

      expect(bed.ptys.spawned).toHaveLength(1);
      await vi.waitFor(() => {
        expect(side.closed).toBe(true);
      });
    });

    it("starts one claude for two opens of a session at once, and refuses the other", async () => {
      await readyTask();
      const { terminalId, page } = offer();
      const side = closeOf(page);

      const outcomes = await Promise.allSettled([
        openSession(offer().terminalId),
        openSession(terminalId),
      ]);

      expect(outcomes.map((outcome) => outcome.status)).toEqual([
        "fulfilled",
        "rejected",
      ]);
      expect(outcomes[1]).toMatchObject({
        reason: { code: "SESSION.ALREADY_RUNNING" },
      });
      expect(bed.ptys.spawned).toHaveLength(1);
      await vi.waitFor(() => {
        expect(side.closed).toBe(true);
      });
    });

    it("hangs up the claude of a session turned off while it was starting", async () => {
      await readyTask();
      const { runtime } = bed;
      const spawn = runtime.spawn.bind(runtime);
      const held = Promise.withResolvers<void>();
      const gate = Promise.withResolvers<void>();
      vi.spyOn(runtime, "spawn").mockImplementationOnce(async (input) => {
        held.resolve();
        await gate.promise;
        return spawn(input);
      });
      const sessions = bed.module.get(SessionService);
      const opening = openSession(offer().terminalId);
      await held.promise;

      const turning = sessions.turn(sessionId, "off");
      await Promise.race([turning, sleep(TURN_SETTLES_MS)]);
      bed.processes.addRow({ pid: FIRST_PTY_PID });
      gate.resolve();
      await opening;
      await turning;

      expect(bed.processes.signals).toContainEqual({
        target: { pgid: FIRST_PTY_PID },
        signal: "SIGHUP",
      });
      expect(
        bed.module
          .get(ProcessService)
          .isOwnerLive({ kind: "session", id: sessionId }),
      ).toBe(false);
      await expect(sessions.startOf(sessionId)).rejects.toMatchObject({
        code: "SESSION.OFF",
      });
    });

    it("keeps a session resumed while its task was still turning off on, once its old claude ends", async () => {
      const taskId = await readyTask();
      bed.processes.addRow({ pid: FIRST_PTY_PID });
      await openSession(offer().terminalId);
      const processes = bed.module.get(ProcessService);
      const reapOwner = processes.reapOwner.bind(processes);
      const reaping = Promise.withResolvers<void>();
      vi.spyOn(processes, "reapOwner").mockImplementationOnce(async (owner) => {
        await reaping.promise;
        return reapOwner(owner);
      });
      const off = turnOff();
      await vi.waitFor(() => {
        expect(processes.reapOwner).toHaveBeenCalled();
      });

      await bed.module.get(SessionService).turn(sessionId, "on");
      bed.events.publish(new SessionTurnedOnEvent(taskId));
      reaping.resolve();
      await off;
      bed.ptys.spawned[0]?.exit({ code: null, signal: "SIGHUP", error: null });

      await vi.waitFor(async () => {
        await expect(bed.module.get(TaskService).stateOf(taskId)).resolves.toBe(
          "on",
        );
      });
      await vi.waitFor(() => {
        expect(bed.logger.messages("info")).toContain(
          "the program of a session turned off ended",
        );
      });
      const found = await bed.module.get(SessionService).forTasks([taskId]);
      expect(found.get(taskId)?.[0]?.state).toBe("on");
    });

    it("refuses a session that is off", async () => {
      await readyTask();
      await bed.module.get(SessionService).turn(sessionId, "off");

      await expect(openSession(offer().terminalId)).rejects.toMatchObject({
        code: "SESSION.OFF",
      });
      expect(bed.ptys.spawned).toEqual([]);
    });

    it("refuses a session whose task is off", async () => {
      const taskId = await readyTask();
      await turnOff();
      const orphanId = "0190a3c2-7b1e-7c00-a000-000000000001";
      await bed.module.get(SessionService).create({
        ...firstSessionOf(taskId),
        id: orphanId,
        taskId,
        prompt: "Later",
      });

      await expect(
        openSession(offer().terminalId, orphanId),
      ).rejects.toMatchObject({ code: "TASK.OFF" });
      expect(bed.ptys.spawned).toEqual([]);
    });

    it("refuses a session whose task's launch has not passed", async () => {
      await bed.createTask({ index: 1, title: "Fix the login" });
      bed.scripts.write(bed.launchOf(WORKTREE), "#!/bin/sh\necho hi\n");
      await bed.service.run(scriptTaskId(1), "launch");

      await expect(openSession(offer().terminalId)).rejects.toMatchObject({
        code: "SCRIPT.LAUNCH_NOT_PASSED",
      });
      expect(bed.ptys.spawned).toEqual([]);
    });

    it("refuses a shell for a session", async () => {
      await readyTask();

      await expect(
        open(offer().terminalId, {
          program: "shell",
          taskId: null,
          sessionId,
        }),
      ).rejects.toBeInstanceOf(ArgumentInvalidException);
    });

    it("turns the session off when its claude ends", async () => {
      await readyTask();
      await openSession(offer().terminalId);

      bed.ptys.spawned[0]?.exit({ code: 0, signal: null, error: null });

      await vi.waitFor(async () => {
        const found = await bed.module
          .get(SessionService)
          .forTasks([scriptTaskId(1)]);
        expect(found.get(scriptTaskId(1))?.[0]?.state).toBe("off");
      });
    });

    it("passes the session's hook token in its claude's environment, never in its arguments", async () => {
      await readyTask();

      await openSession(offer().terminalId);

      const input = bed.ptys.spawned[0]?.input;
      const token = input?.env.VERDIKT_HOOK_TOKEN ?? "";
      expect(token).toMatch(/^[\w-]{43}$/u);
      expect(input?.args.join(" ")).not.toContain(token);
      expect(input?.env).toHaveProperty("VERDIKT_PORT");
    });

    it("gives the session how its claude ended, so a crash fails it", async () => {
      await readyTask();
      const ended = vi.spyOn(bed.module.get(SessionService), "ended");
      await openSession(offer().terminalId);

      bed.ptys.spawned[0]?.exit({ code: 1, signal: null, error: null });

      await vi.waitFor(async () => {
        const found = await bed.module
          .get(SessionService)
          .forTasks([scriptTaskId(1)]);
        expect(found.get(scriptTaskId(1))?.[0]?.status).toBe("failed");
      });
      expect(ended).toHaveBeenCalledWith(sessionId, {
        code: 1,
        signal: null,
        error: null,
      });
    });

    it("gives the session no exit when Verdikt closed its terminal, so it never fails", async () => {
      await readyTask();
      bed.processes.addRow({ pid: FIRST_PTY_PID });
      const ended = vi.spyOn(bed.module.get(SessionService), "ended");
      const { terminalId } = offer();
      await openSession(terminalId);

      const closing = bed.terminals.close({ terminalId });
      bed.ptys.spawned[0]?.exit({ code: null, signal: "SIGTERM", error: null });
      await closing;

      await vi.waitFor(() => {
        expect(ended).toHaveBeenCalledWith(sessionId, null);
      });
      const found = await bed.module
        .get(SessionService)
        .forTasks([scriptTaskId(1)]);
      expect(found.get(scriptTaskId(1))?.[0]?.status).toBe("idle");
    });

    it("gives the session how its claude ended when the page closes its terminal after the claude ended by itself, so a crash still fails it", async () => {
      await readyTask();
      const ended = vi.spyOn(bed.module.get(SessionService), "ended");
      const { terminalId } = offer();
      await openSession(terminalId);
      bed.ptys.spawned[0]?.exit({ code: 3, signal: null, error: null });
      await bed.terminals.close({ terminalId });

      await vi.waitFor(() => {
        expect(ended).toHaveBeenCalled();
      });
      expect(ended.mock.calls).toEqual([
        [sessionId, { code: 3, signal: null, error: null }],
      ]);
      const found = await bed.module
        .get(SessionService)
        .forTasks([scriptTaskId(1)]);
      expect(found.get(scriptTaskId(1))?.[0]?.status).toBe("failed");
    });

    it("answers the status probe of the session's claude, and gives the session the reports it reads", async () => {
      await readyTask();
      const reported = vi.spyOn(bed.module.get(SessionService), "reported");
      await openSession(offer().terminalId);
      const claude = bed.ptys.spawned[0];

      claude?.emit("\u001B]7501;?\u0007\u001B[c");
      claude?.emit("\u001B]7501;state=idle:app=claude-code\u0007");

      expect(claude?.written).toEqual([
        "\u001B]7501;?:states=idle,working,done,blocked,error:kinds=permission,question,auth\u001B\\",
      ]);
      expect(reported.mock.calls).toEqual([[sessionId, "idle"]]);
    });

    it("keeps the last screen of the session's claude once it ends", async () => {
      await readyTask();
      await openSession(offer().terminalId);

      bed.ptys.spawned[0]?.emit("Done.");
      bed.ptys.spawned[0]?.exit({ code: 0, signal: null, error: null });

      await vi.waitFor(async () => {
        await expect(
          bed.module.get(SessionService).lastScreen(sessionId),
        ).resolves.toBe("Done.");
      });
    });

    it("keeps no last screen of the shell of a task", async () => {
      const taskId = await readyTask();
      const kept = vi.spyOn(bed.module.get(SessionService), "keepScreen");
      await open(offer().terminalId, { program: "shell", taskId });

      bed.ptys.spawned[0]?.emit("$ ls");
      bed.ptys.spawned[0]?.exit({ code: 0, signal: null, error: null });
      await sleep(TURN_SETTLES_MS);

      expect(kept).not.toHaveBeenCalled();
    });

    it("answers no status probe in the shell of a task", async () => {
      const taskId = await readyTask();
      await open(offer().terminalId, { program: "shell", taskId });

      bed.ptys.spawned[0]?.emit("\u001B]7501;?\u0007");

      expect(bed.ptys.spawned[0]?.written).toEqual([]);
    });

    it("logs an end it could not keep, and still ends the terminal", async () => {
      await readyTask();
      vi.spyOn(bed.module.get(SessionService), "ended").mockRejectedValueOnce(
        new Error("disk full"),
      );

      await openSession(offer().terminalId);
      bed.ptys.spawned[0]?.exit({ code: 0, signal: null, error: null });

      await vi.waitFor(() => {
        expect(bed.logger.messages("error")).toEqual(
          expect.arrayContaining(["the end of a session could not be kept"]),
        );
      });
    });
  });
});
