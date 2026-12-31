import { SessionAlreadyRunningException } from "@repo/core/modules/session/domain/session/session.exceptions";
import { SessionService } from "@repo/core/modules/session/session.service";
import { StartSessionCommand } from "@repo/core/modules/terminal/commands/start-session/start-session.command";
import { AwaitSessionStartQuery } from "@repo/core/modules/terminal/queries/await-session-start/await-session-start.query";
import type { AwaitSessionStartResponseDto } from "@repo/core/modules/terminal/queries/await-session-start/await-session-start.response.dto";
import { DetachedStartService } from "@repo/core/modules/terminal/services/detached-start/detached-start.service";
import {
  createFlowTask,
  FLOW_BED_ROOT,
} from "@repo/core/test-utils/flow-testing";
import {
  bootStepTerminals,
  type StepTerminalBed,
} from "@repo/core/test-utils/step-terminal-testing";
import {
  fakeProcessesOf,
  firstSessionOf,
} from "@repo/core/test-utils/task-creation-testing";
import { pause } from "@repo/core/test-utils/terminal-testing";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const TASK_ID = "0190a3c2-7b1e-7c00-8000-000000000001";
const SESSION_ID = firstSessionOf(TASK_ID).id;
const GRACE_MS = 40;
const FIRST_CLAUDE_PID = 8000;

interface LeavingClaude {
  off: Promise<unknown>;
  leave: () => void;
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

  async function createTask(prompt = "Write the tests"): Promise<void> {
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

  async function started(): Promise<AwaitSessionStartResponseDto | null> {
    await bed.commands.execute(
      new StartSessionCommand({ sessionId: SESSION_ID }),
    );
    return settled();
  }

  function settled(): Promise<AwaitSessionStartResponseDto | null> {
    return bed.queries.execute(
      new AwaitSessionStartQuery({ sessionId: SESSION_ID }),
    );
  }

  async function turnedOn(): Promise<void> {
    await sessions.turn(SESSION_ID, "on");
    await bed.commands.execute(
      new StartSessionCommand({ sessionId: SESSION_ID }),
    );
  }

  async function turnedOff(): Promise<LeavingClaude> {
    const claude = await bed.claudeAt(0);
    const processes = fakeProcessesOf(bed.module);
    const off = sessions.turn(SESSION_ID, "off");
    await vi.waitFor(() => {
      expect(processes.signals).not.toEqual([]);
    });
    return {
      off,
      leave: () => {
        processes.remove(FIRST_CLAUDE_PID);
        claude.exit({ code: null, signal: "SIGHUP", error: null });
      },
    };
  }

  it("starts the claude of a session with no page, once its worktree is ready", async () => {
    await createTask();

    await expect(started()).resolves.toEqual({ kind: "started", code: null });

    expect(bed.ptys.spawned).toHaveLength(1);
    expect(sessions.isLive(SESSION_ID)).toBe(true);
  });

  it("starts one claude when it is asked twice", async () => {
    await createTask();

    await Promise.all([started(), started()]);
    await started();

    expect(bed.ptys.spawned).toHaveLength(1);
  });

  it("keeps the claude running when the page goes", async () => {
    await createTask();
    await started();

    bed.terminals.pageGone();
    await pause(GRACE_MS * 3);

    expect(sessions.isLive(SESSION_ID)).toBe(true);
  });

  it("starts again a session turned off then on, and its task with it", async () => {
    await createTask();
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

  describe("while the program of the session still leaves", () => {
    beforeEach(async () => {
      const processes = fakeProcessesOf(bed.module);
      processes.addRow({ pid: FIRST_CLAUDE_PID });
      processes.unkillable.add(FIRST_CLAUDE_PID);
      await createTask();
      await started();
    });

    it("starts the session turned on once that program is gone, and not before", async () => {
      const { off, leave } = await turnedOff();

      await turnedOn();
      await pause(GRACE_MS);
      expect(bed.ptys.spawned).toHaveLength(1);
      leave();

      await expect(settled()).resolves.toEqual({ kind: "started", code: null });
      await off;
      expect(bed.ptys.spawned).toHaveLength(2);
      expect(sessions.isLive(SESSION_ID)).toBe(true);
    });

    it("starts one claude when it is turned on twice", async () => {
      const { off, leave } = await turnedOff();

      await Promise.all([turnedOn(), turnedOn()]);
      leave();

      await expect(settled()).resolves.toEqual({ kind: "started", code: null });
      await off;
      expect(bed.ptys.spawned).toHaveLength(2);
    });

    it("starts nothing when it is turned off again meanwhile", async () => {
      const { off, leave } = await turnedOff();

      await turnedOn();
      const again = sessions.turn(SESSION_ID, "off");
      await pause(GRACE_MS);
      leave();

      await expect(settled()).resolves.toEqual({ kind: "off", code: null });
      await Promise.all([off, again]);
      expect(bed.ptys.spawned).toHaveLength(1);
      expect(sessions.isLive(SESSION_ID)).toBe(false);
    });

    it("starts nothing when the app quits meanwhile", async () => {
      const { off, leave } = await turnedOff();

      await turnedOn();
      await sessions.quitting();
      leave();

      await expect(settled()).resolves.toEqual({ kind: "off", code: null });
      await off;
      expect(bed.ptys.spawned).toHaveLength(1);
    });

    it("no longer waits for it once the host stops", async () => {
      const { off, leave } = await turnedOff();
      await turnedOn();

      bed.module.get(DetachedStartService).onModuleDestroy();

      await expect(settled()).resolves.toEqual({ kind: "off", code: null });
      leave();
      await off;
      expect(bed.ptys.spawned).toHaveLength(1);
    });
  });

  it("refuses to start a session that is off", async () => {
    await createTask();
    await sessions.turn(SESSION_ID, "off");

    await expect(started()).rejects.toMatchObject({ code: "SESSION.OFF" });
  });

  it("leaves the session of a flow step to its flow", async () => {
    await createTask("/alone add a button");

    await expect(started()).resolves.toEqual({
      kind: "played-by-flow",
      code: null,
    });

    await bed.claudeAt(0);
    expect(bed.ptys.spawned).toHaveLength(1);
  });

  it("says why a session could not start", async () => {
    await createTask();
    vi.spyOn(sessions, "start").mockRejectedValue(
      new SessionAlreadyRunningException("its conversation is open elsewhere"),
    );

    await expect(started()).resolves.toEqual({
      kind: "failed",
      code: "SESSION.ALREADY_RUNNING",
    });
  });

  it("knows nothing of a session it was not asked to start", async () => {
    await createTask();

    await expect(
      bed.queries.execute(
        new AwaitSessionStartQuery({ sessionId: SESSION_ID }),
      ),
    ).resolves.toBeNull();
  });
});
