import { SessionService } from "@repo/core/modules/session/session.service";
import { PressInSessionCommand } from "@repo/core/modules/terminal/commands/press-in-session/press-in-session.command";
import { SendToSessionCommand } from "@repo/core/modules/terminal/commands/send-to-session/send-to-session.command";
import { StartSessionCommand } from "@repo/core/modules/terminal/commands/start-session/start-session.command";
import { AwaitSessionStartQuery } from "@repo/core/modules/terminal/queries/await-session-start/await-session-start.query";
import {
  createFlowTask,
  FLOW_BED_ROOT,
} from "@repo/core/test-utils/flow-testing";
import {
  bootStepTerminals,
  type StepTerminalBed,
} from "@repo/core/test-utils/step-terminal-testing";
import { firstSessionOf } from "@repo/core/test-utils/task-creation-testing";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

const TASK_ID = "0190a3c2-7b1e-7c00-8000-000000000001";
const SESSION_ID = firstSessionOf(TASK_ID).id;
const TAKES_PASTES = "\u001B[?2004h";

describe("SessionTypingService", () => {
  let bed: StepTerminalBed;
  let sessions: SessionService;

  beforeEach(async () => {
    bed = await bootStepTerminals({
      graceMs: 1000,
      idleMs: 100,
      typing: { readyWithinMs: 120, lookEveryMs: 10 },
    });
    sessions = bed.module.get(SessionService);
    bed.skillDisk.put(`${FLOW_BED_ROOT}/.claude/skills`, []);
    await createFlowTask(bed, {
      startRef: null,
      inputs: null,
      from: "base",
      orgId: null,
      id: TASK_ID,
      prompt: "Write the tests",
      session: firstSessionOf(TASK_ID),
    });
  });

  afterEach(async () => {
    await bed.module.close();
  });

  async function start(): Promise<void> {
    await bed.commands.execute(
      new StartSessionCommand({ sessionId: SESSION_ID, kept: true }),
    );
    await bed.queries.execute(
      new AwaitSessionStartQuery({ sessionId: SESSION_ID }),
    );
  }

  function send(text: string): Promise<void> {
    return bed.commands.execute(
      new SendToSessionCommand({ sessionId: SESSION_ID, text }),
    );
  }

  it("sends a message as one paste, then Enter", async () => {
    await start();
    const claude = await bed.claudeAt(0);
    claude.emit(TAKES_PASTES);

    await send("Run the tests\nthen commit");

    expect(claude.written).toEqual([
      "\u001B[200~Run the tests\nthen commit\u001B[201~",
      "\r",
    ]);
  });

  it("types the message another module sends to a session", async () => {
    await start();
    const claude = await bed.claudeAt(0);
    claude.emit(TAKES_PASTES);

    await sessions.typing().send({ sessionId: SESSION_ID, text: "Go on" });

    expect(claude.written).toEqual(["\u001B[200~Go on\u001B[201~", "\r"]);
  });

  it("waits for an agent that is still starting", async () => {
    await start();
    const claude = await bed.claudeAt(0);
    setTimeout(() => {
      claude.emit(TAKES_PASTES);
    }, 40);

    await send("Go on");

    expect(claude.written).toHaveLength(2);
  });

  it("gives up on an agent that never takes a message", async () => {
    await start();

    await expect(send("Go on")).rejects.toMatchObject({
      code: "SESSION.NOT_READY",
    });
  });

  it("refuses a message to a session that waits for an answer, and takes the keys that answer", async () => {
    await start();
    const claude = await bed.claudeAt(0);
    claude.emit(TAKES_PASTES);
    await sessions.awaitPerson({
      questionId: "question-1",
      taskId: TASK_ID,
      sessionId: SESSION_ID,
      request: "wants to delete a task",
    });

    await expect(send("Go on")).rejects.toMatchObject({
      code: "SESSION.WAITING_FOR_INPUT",
    });
    await bed.commands.execute(
      new PressInSessionCommand({ sessionId: SESSION_ID, keys: ["2"] }),
    );

    expect(claude.written).toEqual(["2"]);
  });

  it("refuses a message and a key to a session that is off", async () => {
    await start();
    await sessions.turn(SESSION_ID, "off");

    await expect(send("Go on")).rejects.toMatchObject({ code: "SESSION.OFF" });
    await expect(
      bed.commands.execute(
        new PressInSessionCommand({ sessionId: SESSION_ID, keys: ["Enter"] }),
      ),
    ).rejects.toMatchObject({ code: "SESSION.OFF" });
  });

  it("shows the control characters of a message instead of letting them end the paste", async () => {
    await start();
    const claude = await bed.claudeAt(0);
    claude.emit(TAKES_PASTES);

    await send("a\u001B[201~b");

    expect(claude.written[0]).toBe("\u001B[200~a\u241B[201~b\u001B[201~");
  });
});
