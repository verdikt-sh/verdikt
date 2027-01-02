import { MessageChannel } from "node:worker_threads";

import { SessionService } from "@repo/core/modules/session/session.service";
import { DetachedStartService } from "@repo/core/modules/terminal/services/detached-start/detached-start.service";
import { SessionRestartService } from "@repo/core/modules/terminal/services/session-restart/session-restart.service";
import {
  createFlowTask,
  FLOW_BED_ROOT,
} from "@repo/core/test-utils/flow-testing";
import {
  bootTerminalAccounts,
  type TerminalAccountBed,
} from "@repo/core/test-utils/session-account-testing";
import { firstSessionOf } from "@repo/core/test-utils/task-creation-testing";
import {
  framesOf,
  pause,
  TERMINAL_SIZE,
} from "@repo/core/test-utils/terminal-testing";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const TASK_ID = "0190a3c2-7b1e-7c00-8000-000000000001";
const SESSION_ID = firstSessionOf(TASK_ID).id;
const GRACE_MS = 60;
const FLOW = `steps:
  - skill: research
  - skill: implement
`;

describe("SessionRestartService", () => {
  let bed: TerminalAccountBed;
  let sessions: SessionService;
  let work = "";
  let offered = 0;

  beforeEach(async () => {
    bed = await bootTerminalAccounts({ graceMs: GRACE_MS, idleMs: 100 });
    sessions = bed.module.get(SessionService);
    bed.skillDisk.put(`${FLOW_BED_ROOT}/.claude/skills`, [
      { folder: "research", text: "" },
      { folder: "implement", text: "" },
    ]);
    bed.flowDisk.put(`${FLOW_BED_ROOT}/.verdikt/flows`, [
      { name: "pair", text: FLOW },
    ]);
    work = await bed.addAccount("alex@example.com");
  });

  afterEach(async () => {
    await bed.module.close();
  });

  async function createTask(prompt: string): Promise<void> {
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

  async function open(): Promise<MessageChannel["port1"]> {
    offered += 1;
    const terminalId = `terminal-${String(offered)}`;
    const { port1, port2 } = new MessageChannel();
    bed.terminals.offerTerminalPort(terminalId, port2);
    await bed.terminals.open({
      terminalId,
      program: "agent",
      sessionId: SESSION_ID,
      taskId: null,
      cwd: null,
      ...TERMINAL_SIZE,
    });
    return port1;
  }

  function changeTo(running: "each" | "restart"): Promise<void> {
    return bed.accounts.changeSpaceAccount({
      spaceId: "personal",
      accountId: work,
      running,
    });
  }

  async function accountRunning(): Promise<string | null> {
    const { overview } = await bed.accounts.overview({
      readsSignIns: false,
    });
    return (
      overview.sessions.find(({ sessionId }) => sessionId === SESSION_ID)
        ?.accountId ?? null
    );
  }

  async function stateOf(): Promise<string | undefined> {
    return (await sessions.forTasks([TASK_ID])).get(TASK_ID)?.[0]?.state;
  }

  it("restarts a session on the new account of its space, and gives it to the page that opens it", async () => {
    await createTask("add a button");
    await open();
    const before = await bed.claudeAt(0);

    await changeTo("restart");

    const after = await bed.claudeAt(1);
    expect(before.disposed).toBe(true);
    expect(after.input.env.FAKE_ACCOUNT_FOLDER).toBe(`/accounts/${work}`);
    after.emit("back again");
    const frames = framesOf(await open());
    await vi.waitFor(() => {
      expect(JSON.stringify(frames)).toContain("back again");
    });
    expect(bed.ptys.spawned).toHaveLength(2);
    await expect(stateOf()).resolves.toBe("on");
    await expect(accountRunning()).resolves.toBe(work);
  });

  it("keeps a session a command started running with no page, once moved to its new account", async () => {
    await createTask("add a button");
    const starts = bed.module.get(DetachedStartService);
    starts.ask({ sessionId: SESSION_ID, taskId: TASK_ID, kept: true });
    await expect(starts.settled(SESSION_ID)).resolves.toEqual({
      kind: "started",
    });

    await changeTo("restart");
    await bed.claudeAt(1);
    bed.terminals.pageGone();
    await pause(GRACE_MS * 3);

    expect(sessions.isLive(SESSION_ID)).toBe(true);
  });

  it("moves a session whose program is only starting", async () => {
    await createTask("add a button");
    const spawn = bed.runtime.spawn.bind(bed.runtime);
    const reached = Promise.withResolvers<void>();
    const gate = Promise.withResolvers<void>();
    vi.spyOn(bed.runtime, "spawn").mockImplementationOnce(async (...given) => {
      reached.resolve();
      await gate.promise;
      return spawn(...given);
    });
    const opened = open();
    await reached.promise;

    await changeTo("restart");
    gate.resolve();
    await opened;

    const after = await bed.claudeAt(1);
    expect(after.input.env.FAKE_ACCOUNT_FOLDER).toBe(`/accounts/${work}`);
    await vi.waitFor(async () => {
      await expect(accountRunning()).resolves.toBe(work);
    });
    await expect(stateOf()).resolves.toBe("on");
  });

  it("moves a session whose space changes between its last check and its program", async () => {
    await createTask("add a button");
    const settles = bed.accounts.settles.bind(bed.accounts);
    vi.spyOn(bed.accounts, "settles").mockImplementationOnce(
      async (...given) => {
        const settled = await settles(...given);
        await changeTo("restart");
        return settled;
      },
    );

    await open();

    const after = await bed.claudeAt(1);
    expect(after.input.env.FAKE_ACCOUNT_FOLDER).toBe(`/accounts/${work}`);
    await vi.waitFor(async () => {
      await expect(accountRunning()).resolves.toBe(work);
    });
    await expect(stateOf()).resolves.toBe("on");
  });

  it("leaves the session on whenever its restart is cut short", async () => {
    await createTask("add a button");
    await open();
    await bed.claudeAt(0);
    vi.spyOn(bed.terminals, "close").mockRejectedValueOnce(new Error("cut"));

    await expect(
      bed.module
        .get(SessionRestartService)
        .restart({ sessionId: SESSION_ID, taskId: TASK_ID }),
    ).rejects.toThrow("cut");

    expect(bed.ptys.spawned).toHaveLength(1);
    await expect(stateOf()).resolves.toBe("on");
  });

  it("refuses to remove the account a flow step runs on, and the step goes on", async () => {
    await bed.personalUses(work);
    await createTask("/pair add a button");
    const step = await bed.claudeAt(0);
    await vi.waitFor(async () => {
      await expect(accountRunning()).resolves.toBe(work);
    });

    await expect(
      bed.accounts.remove({ accountId: work }),
    ).rejects.toMatchObject({ code: "AGENT_ACCOUNT.PLAYS_FLOW_STEP" });

    expect(step.disposed).toBe(false);
    await expect(bed.failureOf(SESSION_ID, 0)).resolves.toBeNull();
  });

  it("restarts one session alone, once its new account is chosen", async () => {
    await createTask("add a button");
    await open();
    await bed.claudeAt(0);
    await changeTo("each");
    await pause(GRACE_MS);
    expect(bed.ptys.spawned).toHaveLength(1);

    await bed.accounts.chooseForSession({
      sessionId: SESSION_ID,
      accountId: work,
    });

    await bed.claudeAt(1);
    await vi.waitFor(async () => {
      await expect(accountRunning()).resolves.toBe(work);
    });
  });

  it("never restarts the session of a running flow step, and counts it apart", async () => {
    await createTask("/pair add a button");
    const step = await bed.claudeAt(0);
    await vi.waitFor(async () => {
      await expect(accountRunning()).resolves.toBe("own");
    });
    await expect(
      bed.accounts.changeFacts({ spaceId: "personal", accountId: work }),
    ).resolves.toEqual({ running: 1, interrupted: 0, inFlowRuns: 1 });

    await changeTo("restart");
    await pause(GRACE_MS);

    expect(step.disposed).toBe(false);
    expect(bed.ptys.spawned).toHaveLength(1);
    await expect(bed.failureOf(SESSION_ID, 0)).resolves.toBeNull();

    await bed.flows.next({ sessionId: SESSION_ID, fromStep: 0 });
    const next = await bed.claudeAt(1);
    expect(next.input.env.FAKE_ACCOUNT_FOLDER).toBe(`/accounts/${work}`);
  });

  it("leaves off a session turned off just before its restart", async () => {
    await createTask("add a button");
    await open();
    await bed.claudeAt(0);
    await sessions.turn(SESSION_ID, "off");

    await bed.module
      .get(SessionRestartService)
      .restart({ sessionId: SESSION_ID, taskId: TASK_ID });

    expect(bed.ptys.spawned).toHaveLength(1);
    await expect(stateOf()).resolves.toBe("off");
  });

  it("turns off the sessions of an account that is removed, and closes their terminal", async () => {
    await bed.personalUses(work);
    await createTask("add a button");
    await open();
    const claude = await bed.claudeAt(0);

    await bed.accounts.remove({ accountId: work });

    expect(claude.disposed).toBe(true);
    await expect(stateOf()).resolves.toBe("off");
  });
});
