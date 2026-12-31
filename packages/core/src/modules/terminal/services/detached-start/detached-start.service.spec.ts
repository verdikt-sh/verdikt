import { randomUUID } from "node:crypto";
import { MessageChannel } from "node:worker_threads";

import { ScriptService } from "@repo/core/modules/script/script.service";
import { SessionAlreadyRunningException } from "@repo/core/modules/session/domain/session/session.exceptions";
import { SessionService } from "@repo/core/modules/session/session.service";
import { StartSessionCommand } from "@repo/core/modules/terminal/commands/start-session/start-session.command";
import { AwaitSessionStartQuery } from "@repo/core/modules/terminal/queries/await-session-start/await-session-start.query";
import type { AwaitSessionStartResponseDto } from "@repo/core/modules/terminal/queries/await-session-start/await-session-start.response.dto";
import {
  addFlowSession,
  createFlowTask,
  FLOW_BED_ROOT,
} from "@repo/core/test-utils/flow-testing";
import {
  fakeScriptsOf,
  SCRIPT_TEST_WORKTREES,
} from "@repo/core/test-utils/script-testing";
import {
  bootStepTerminals,
  type StepTerminalBed,
} from "@repo/core/test-utils/step-terminal-testing";
import { firstSessionOf } from "@repo/core/test-utils/task-creation-testing";
import {
  framesOf,
  pause,
  TERMINAL_SIZE as SIZE,
} from "@repo/core/test-utils/terminal-testing";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const TASK_ID = "0190a3c2-7b1e-7c00-8000-000000000001";
const SESSION_ID = firstSessionOf(TASK_ID).id;
const GRACE_MS = 40;
const LIMIT = 64;
const LAUNCH_PID = 5000;

async function createTask(
  bed: StepTerminalBed,
  prompt = "Write the tests",
): Promise<void> {
  await createFlowTask(bed, {
    startRef: null,
    inputs: null,
    from: "base",
    orgId: null,
    id: TASK_ID,
    prompt,
    session: firstSessionOf(TASK_ID),
  });
}

function openPage(bed: StepTerminalBed): {
  opening: Promise<void>;
  frames: unknown[];
} {
  const terminalId = randomUUID();
  const { port1, port2 } = new MessageChannel();
  bed.terminals.offerTerminalPort(terminalId, port2);
  const frames = framesOf(port1);
  const opening = bed.terminals.open({
    terminalId,
    program: "agent",
    sessionId: SESSION_ID,
    taskId: null,
    cwd: null,
    ...SIZE,
    cols: 132,
  });
  return { opening, frames };
}

async function createTaskAskingToLaunch(bed: StepTerminalBed) {
  const { scripts, processes } = fakeScriptsOf(bed.module);
  scripts.write(
    `${SCRIPT_TEST_WORKTREES}/write-the-tests/.verdikt/launch.sh`,
    "#!/bin/sh\nexit 0\n",
  );
  await createTask(bed);
  const fingerprint = await bed.launchIs(TASK_ID, "waiting");
  return {
    processes,
    trust: async () => {
      await bed.module
        .get(ScriptService)
        .approve({ taskId: TASK_ID, script: "launch", fingerprint });
      await vi.waitFor(() => {
        expect(processes.spawned).toHaveLength(1);
      });
    },
    end: async (code: number) => {
      processes.exit(LAUNCH_PID + processes.spawned.length - 1, {
        code,
        signal: null,
        error: null,
      });
      await bed.launchIs(TASK_ID, code === 0 ? "passed" : "failed");
    },
  };
}

describe("DetachedStartService", () => {
  let bed: StepTerminalBed;
  let sessions: SessionService;

  beforeEach(async () => {
    bed = await bootStepTerminals({ graceMs: GRACE_MS, idleMs: 100 });
    sessions = bed.module.get(SessionService);
    bed.skillDisk.put(`${FLOW_BED_ROOT}/.claude/skills`, [
      { folder: "research", text: "" },
    ]);
    bed.flowDisk.put(`${FLOW_BED_ROOT}/.verdikt/flows`, [
      { name: "alone", text: "steps:\n  - skill: research\n" },
    ]);
  });

  afterEach(async () => {
    vi.restoreAllMocks();
    await bed.module.close();
  });

  function ask({ kept }: { kept: boolean }): Promise<void> {
    return bed.commands.execute(
      new StartSessionCommand({ sessionId: SESSION_ID, kept }),
    );
  }

  async function started({
    kept = true,
  } = {}): Promise<AwaitSessionStartResponseDto | null> {
    await ask({ kept });
    return bed.queries.execute(
      new AwaitSessionStartQuery({ sessionId: SESSION_ID }),
    );
  }

  it("starts the claude of a session with no page, once its worktree is ready", async () => {
    await createTask(bed);

    await expect(started()).resolves.toEqual({ kind: "started", code: null });

    expect(bed.ptys.spawned).toHaveLength(1);
    expect(sessions.isLive(SESSION_ID)).toBe(true);
  });

  it("starts one claude when it is asked twice", async () => {
    await createTask(bed);

    await Promise.all([started(), started()]);
    await started();

    expect(bed.ptys.spawned).toHaveLength(1);
  });

  it("keeps the claude running when the page goes", async () => {
    await createTask(bed);
    await started();

    bed.terminals.pageGone();
    await pause(GRACE_MS * 3);

    expect(sessions.isLive(SESSION_ID)).toBe(true);
  });

  it("starts again a session turned off then on, and its task with it", async () => {
    await createTask(bed);
    await started();
    const claude = await bed.claudeAt(0);
    await bed.turnTask(TASK_ID, "off");
    await vi.waitFor(() => {
      expect(sessions.isLive(SESSION_ID)).toBe(false);
    });
    claude.exit({ code: null, signal: "SIGTERM", error: null });
    await pause(GRACE_MS);
    await bed.turnTask(TASK_ID, "on");
    await sessions.turn(SESSION_ID, "on");

    await expect(started()).resolves.toEqual({ kind: "started", code: null });
    expect(bed.ptys.spawned).toHaveLength(2);
  });

  it("refuses to start a session that is off", async () => {
    await createTask(bed);
    await sessions.turn(SESSION_ID, "off");

    await expect(started()).rejects.toMatchObject({ code: "SESSION.OFF" });
  });

  it("leaves the session of a flow step to its flow", async () => {
    await createTask(bed, "/alone add a button");

    await expect(started()).resolves.toEqual({
      kind: "played-by-flow",
      code: null,
    });

    await bed.claudeAt(0);
    expect(bed.ptys.spawned).toHaveLength(1);
  });

  it("says why a session could not start", async () => {
    await createTask(bed);
    vi.spyOn(sessions, "start").mockRejectedValue(
      new SessionAlreadyRunningException("its conversation is open elsewhere"),
    );

    await expect(started()).resolves.toEqual({
      kind: "failed",
      code: "SESSION.ALREADY_RUNNING",
    });
  });

  it("knows nothing of a session it was not asked to start", async () => {
    await createTask(bed);

    await expect(
      bed.queries.execute(
        new AwaitSessionStartQuery({ sessionId: SESSION_ID }),
      ),
    ).resolves.toBeNull();
  });

  describe("asked by the page, for a session it may leave", () => {
    it("runs neither the launch nor the claude until the user trusts the script", async () => {
      const { processes } = await createTaskAskingToLaunch(bed);

      await ask({ kept: false });
      await pause(GRACE_MS * 3);

      expect(processes.spawned).toEqual([]);
      expect(bed.ptys.spawned).toEqual([]);
    });

    it("starts the claude once the launch passed, with no page on the session", async () => {
      const launch = await createTaskAskingToLaunch(bed);
      await ask({ kept: false });
      await launch.trust();
      await pause(GRACE_MS);
      expect(bed.ptys.spawned).toEqual([]);

      await launch.end(0);

      await bed.claudeAt(0);
      await pause(GRACE_MS * 3);
      expect(sessions.isLive(SESSION_ID)).toBe(true);
    });

    it("starts nothing when the launch fails", async () => {
      const launch = await createTaskAskingToLaunch(bed);
      await ask({ kept: false });
      await launch.trust();

      await launch.end(1);
      await pause(GRACE_MS * 3);

      expect(bed.ptys.spawned).toEqual([]);
    });

    it("starts nothing once the session is turned off during the launch", async () => {
      const launch = await createTaskAskingToLaunch(bed);
      await ask({ kept: false });
      await launch.trust();

      await sessions.turn(SESSION_ID, "off");
      await launch.end(0);
      await pause(GRACE_MS * 3);

      expect(bed.ptys.spawned).toEqual([]);
    });

    it("gives up once the task is turned off during the launch", async () => {
      const launch = await createTaskAskingToLaunch(bed);
      const start = started({ kept: false });
      await launch.trust();

      await bed.turnTask(TASK_ID, "off");

      await expect(start).resolves.toEqual({ kind: "off", code: null });
      expect(bed.ptys.spawned).toEqual([]);
    });

    it("starts nothing once the session is archived during the launch", async () => {
      const launch = await createTaskAskingToLaunch(bed);
      await ask({ kept: false });
      await launch.trust();

      await sessions.archive(SESSION_ID);
      await launch.end(0);
      await pause(GRACE_MS * 3);

      expect(bed.ptys.spawned).toEqual([]);
    });

    it("starts a session added to a task that was off, once its launch passed again", async () => {
      const added = "0190a3c2-7b1e-7c00-9000-0000000000a2";
      await createTask(bed);
      await bed.launchIs(TASK_ID, "absent");
      await bed.turnTask(TASK_ID, "off");
      await addFlowSession(bed, {
        ...firstSessionOf(TASK_ID),
        id: added,
        taskId: TASK_ID,
        prompt: "Add a test for the expiry",
      });

      await bed.commands.execute(
        new StartSessionCommand({ sessionId: added, kept: false }),
      );

      await vi.waitFor(() => {
        expect(sessions.isLive(added)).toBe(true);
      });
      expect(bed.ptys.spawned).toHaveLength(1);
    });

    it("starts nothing when Verdikt quits during the launch", async () => {
      const launch = await createTaskAskingToLaunch(bed);
      await ask({ kept: false });
      await launch.trust();
      await sessions.quitting();

      await launch.end(0);
      await pause(GRACE_MS * 3);

      expect(bed.ptys.spawned).toEqual([]);
    });

    it("starts nothing when the window closes during the launch, until it is asked again", async () => {
      const launch = await createTaskAskingToLaunch(bed);
      await ask({ kept: false });
      await launch.trust();

      bed.terminals.pageGone();
      await launch.end(0);
      await pause(GRACE_MS * 3);
      expect(bed.ptys.spawned).toEqual([]);

      bed.terminals.pageCame();
      await expect(started({ kept: false })).resolves.toEqual({
        kind: "started",
        code: null,
      });
    });

    it("keeps the prompt for the next start when the window closes as the claude spawns", async () => {
      await createTask(bed);
      const spawn = bed.ptys.spawn.bind(bed.ptys);
      vi.spyOn(bed.ptys, "spawn").mockImplementationOnce((input) => {
        bed.terminals.pageGone();
        return spawn(input);
      });
      await ask({ kept: false });
      const closed = await bed.claudeAt(0);
      await vi.waitFor(() => {
        expect(closed.disposed).toBe(true);
      });

      bed.terminals.pageCame();
      await started({ kept: false });

      const { args } = (await bed.claudeAt(1)).input;
      expect(args).toContain("--session-id");
      expect(args.at(-1)).toBe("Write the tests");
    });

    it("starts nothing for a page whose window closes while its ask is read", async () => {
      await createTask(bed);

      const asked = ask({ kept: false });
      bed.terminals.pageGone();
      await asked;
      await pause(GRACE_MS * 3);

      expect(bed.ptys.spawned).toEqual([]);
    });

    it("starts nothing for an ask that comes after the window closed", async () => {
      await createTask(bed);
      bed.terminals.pageGone();

      await ask({ kept: false });
      await pause(GRACE_MS * 3);

      expect(bed.ptys.spawned).toEqual([]);
    });

    it("starts what a command asks for as the window closes", async () => {
      await createTask(bed);

      const asked = ask({ kept: true });
      bed.terminals.pageGone();
      await asked;

      await bed.claudeAt(0);
      await pause(GRACE_MS * 3);
      expect(sessions.isLive(SESSION_ID)).toBe(true);
    });

    it("closes the claude when the window closes, as for a session its page shows", async () => {
      await createTask(bed);
      await started({ kept: false });
      const claude = await bed.claudeAt(0);

      bed.terminals.pageGone();

      await vi.waitFor(() => {
        expect(claude.disposed).toBe(true);
      });
    });

    it("keeps the claude a command asked for too when the window closes", async () => {
      const launch = await createTaskAskingToLaunch(bed);
      await ask({ kept: false });
      await ask({ kept: true });
      await launch.trust();

      bed.terminals.pageGone();
      await launch.end(0);
      await bed.claudeAt(0);
      bed.terminals.pageGone();
      await pause(GRACE_MS * 3);

      expect(sessions.isLive(SESSION_ID)).toBe(true);
    });

    it.each(["host", "page"] as const)(
      "starts one claude when the page opens the session at the same time, the %s first",
      async (first) => {
        const launch = await createTaskAskingToLaunch(bed);
        if (first === "host") await ask({ kept: false });
        await launch.trust();
        await launch.end(0);

        const { opening, frames } = openPage(bed);
        if (first === "page") await ask({ kept: false });
        await opening;

        (await bed.claudeAt(0)).emit("hello");
        await vi.waitFor(() => {
          expect(JSON.stringify(frames)).toContain("hello");
        });
        await pause(GRACE_MS);
        expect(bed.ptys.spawned).toHaveLength(1);
      },
    );

    it("gives its claude to the page that comes back, at its size and with what it printed", async () => {
      await createTask(bed);
      await started({ kept: false });
      const claude = await bed.claudeAt(0);
      claude.emit("reading the code");

      const { opening, frames } = openPage(bed);
      await opening;

      await vi.waitFor(() => {
        expect(frames[0]).toEqual({
          snapshot: expect.stringContaining("reading the code"),
        });
      });
      expect(claude.size).toEqual({ ...SIZE, cols: 132 });
      expect(bed.ptys.spawned).toHaveLength(1);
    });

    it("gives its claude to the first of two pages, and refuses the second", async () => {
      await createTask(bed);
      await started({ kept: false });

      const pages = [openPage(bed), openPage(bed)].map(
        ({ opening }) => opening,
      );

      await expect(pages[0]).resolves.toBeUndefined();
      await expect(pages[1]).rejects.toMatchObject({
        code: "SESSION.ALREADY_RUNNING",
      });
      expect(bed.ptys.spawned).toHaveLength(1);
    });

    it("leaves the session to its page when too many terminals are open", async () => {
      await createTask(bed);
      const held = Array.from({ length: LIMIT }, (_none, index) => {
        const terminalId = `10000000-0000-4000-8000-${String(index).padStart(12, "0")}`;
        bed.terminals.offerTerminalPort(terminalId, new MessageChannel().port2);
        return terminalId;
      });
      for (const terminalId of held) {
        await bed.terminals.open({
          terminalId,
          program: "agent",
          sessionId: null,
          taskId: null,
          cwd: "/work",
          ...SIZE,
        });
      }

      await expect(started({ kept: false })).resolves.toEqual({
        kind: "failed",
        code: "TERMINAL.LIMIT_REACHED",
      });
      expect(bed.ptys.spawned).toHaveLength(LIMIT);

      await bed.terminals.close({ terminalId: held[0] ?? "" });
      await openPage(bed).opening;
      expect(bed.ptys.spawned).toHaveLength(LIMIT + 1);
    });
  });
});
