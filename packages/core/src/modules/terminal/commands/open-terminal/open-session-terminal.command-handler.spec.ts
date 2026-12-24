import { MessageChannel } from "node:worker_threads";

import { ProcessService } from "@repo/core/modules/process/process.service";
import { SessionService } from "@repo/core/modules/session/session.service";
import { OpenTerminalCommand } from "@repo/core/modules/terminal/commands/open-terminal/open-terminal.command";
import {
  scriptTaskId,
  settledScript,
} from "@repo/core/test-utils/script-testing";
import { firstSessionIdOf } from "@repo/core/test-utils/task-creation-testing";
import {
  bootTaskTerminals,
  deliverHookOf,
  holdReap,
  inSessionQueue,
  pause,
  TERMINAL_SIZE as SIZE,
  type TaskTerminalBed,
} from "@repo/core/test-utils/terminal-testing";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const TASK = scriptTaskId(1);
const SESSION = firstSessionIdOf(TASK);
const HUNG_UP = { code: null, signal: "SIGHUP", error: null };
const CRASH_TOLD_MS = 50;
const CRASH = { code: 1, signal: null, error: null };

async function endedTimes(
  ended: { mock: { results: { value: unknown }[] } },
  times: number,
): Promise<void> {
  await vi.waitUntil(() => ended.mock.results.length === times);
  await Promise.all(ended.mock.results.map(({ value }) => value));
}

describe("OpenTerminalCommandHandler, over the life of a session", () => {
  let bed: TaskTerminalBed;
  let sessions: SessionService;
  let pages: MessageChannel["port1"][];

  beforeEach(async () => {
    pages = [];
    bed = await bootTaskTerminals();
    sessions = bed.module.get(SessionService);
    await bed.createTask({ index: 1, title: "Fix the login" });
    await settledScript(bed.module, {
      taskId: TASK,
      script: "launch",
      statuses: ["absent"],
    });
  });

  afterEach(async () => {
    for (const page of pages) page.close();
    await bed.terminals.closeAll();
    await bed.module.close();
  });

  function openSession(terminalId: string): Promise<void> {
    const { port1, port2 } = new MessageChannel();
    pages.push(port1);
    bed.terminals.offerTerminalPort(terminalId, port2);
    return bed.commands.execute(
      new OpenTerminalCommand({
        terminalId,
        program: "claude",
        taskId: null,
        sessionId: SESSION,
        cwd: null,
        ...SIZE,
      }),
    );
  }

  async function shown() {
    return (await sessions.forTasks([TASK])).get(TASK)?.[0];
  }

  it("keeps a session on, and hears its claude, when the end of the claude before it comes after the new one started", async () => {
    const ended = vi.spyOn(sessions, "ended");
    await openSession("before");
    await sessions.turn(SESSION, "off");
    await sessions.turn(SESSION, "on");
    await openSession("after");

    bed.ptys.spawned[0]?.exit(HUNG_UP);
    await endedTimes(ended, 1);

    await expect(shown()).resolves.toMatchObject({
      state: "on",
      status: "idle",
    });
    expect(deliverHookOf(bed, { ptyIndex: 1, event: "UserPromptSubmit" })).toBe(
      true,
    );
    await vi.waitFor(async () => {
      expect((await shown())?.status).toBe("working");
    });

    bed.ptys.spawned[1]?.exit(CRASH);
    await endedTimes(ended, 2);
    await expect(shown()).resolves.toMatchObject({
      state: "off",
      status: "failed",
    });
  });

  it("fails a session whose claude crashed, even when the close of its terminal is still looking for it as the crash is told", async () => {
    const ended = vi.spyOn(sessions, "ended");
    await openSession("only");
    const { release } = holdReap(
      bed.module.get(ProcessService, { strict: false }),
    );

    const closing = bed.terminals.close({ terminalId: "only" });
    bed.ptys.spawned[0]?.exit(CRASH);
    await pause(CRASH_TOLD_MS);
    release();
    await closing;
    await endedTimes(ended, 1);

    expect(ended).toHaveBeenCalledWith(SESSION, CRASH);
    await expect(shown()).resolves.toMatchObject({
      state: "off",
      status: "failed",
    });
  });

  it("leaves no session working when a hook report arrives while the end of its claude waits its turn", async () => {
    const ended = vi.spyOn(sessions, "ended");
    await openSession("only");
    const gate = Promise.withResolvers<void>();
    const held = inSessionQueue(bed, {
      sessionId: SESSION,
      work: () => gate.promise,
    });

    bed.ptys.spawned[0]?.exit(CRASH);
    await vi.waitFor(() => {
      expect(ended).toHaveBeenCalled();
    });
    deliverHookOf(bed, { ptyIndex: 0, event: "UserPromptSubmit" });
    gate.resolve();
    await held;
    await endedTimes(ended, 1);
    await sessions.rename(SESSION, "After the end");

    await expect(shown()).resolves.toMatchObject({
      state: "off",
      status: "failed",
    });
  });
});
