import { ofType } from "@nestjs/cqrs";
import { ProcessService } from "@repo/core/modules/process/process.service";
import { CreateSessionCommand } from "@repo/core/modules/session/commands/create-session/create-session.command";
import { TurnSessionCommand } from "@repo/core/modules/session/commands/turn-session/turn-session.command";
import { SessionTurnedOnEvent } from "@repo/core/modules/session/domain/session/session-turned-on.event";
import { SessionService } from "@repo/core/modules/session/session.service";
import {
  bootTaskCreation,
  FAKE_CLAUDE,
  type TaskCreationBed,
} from "@repo/core/test-utils/task-creation-testing";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const TASK = "0190a3c2-7b1e-7c00-8000-000000000001";
const SESSION = "0190a3c2-7b1e-7c00-9000-000000000001";
const OWNER = { kind: "session", id: SESSION } as const;

describe("TurnSessionCommandHandler", () => {
  let bed: TaskCreationBed;
  let seen: SessionTurnedOnEvent[];

  beforeEach(async () => {
    bed = await bootTaskCreation();
    await bed.commands.execute(
      new CreateSessionCommand({
        id: SESSION,
        taskId: TASK,
        prompt: "Write the tests",
        agent: null,
        model: "opus",
        effort: "high",
        permissionMode: "own",
        fastMode: false,
      }),
    );
    seen = [];
    bed.events.pipe(ofType(SessionTurnedOnEvent)).subscribe((event) => {
      seen.push(event);
    });
  });

  afterEach(async () => {
    await bed.module.close();
  });

  function turn(state: "on" | "off"): Promise<void> {
    return bed.commands.execute(
      new TurnSessionCommand({ sessionId: SESSION, state }),
    );
  }

  async function stateOf(): Promise<string | undefined> {
    const found = await bed.module.get(SessionService).forTasks([TASK]);
    return found.get(TASK)?.[0]?.state;
  }

  it("brings the conversation back before the session turns on, and leaves the session off when it cannot come", async () => {
    const sessions = bed.module.get(SessionService);
    await turn("off");
    const bringBack = vi
      .spyOn(sessions, "bringConversationBack")
      .mockRejectedValueOnce(new Error("the server is away"));

    await expect(turn("on")).rejects.toThrow("the server is away");
    await expect(stateOf()).resolves.toBe("off");
    expect(seen).toEqual([]);

    await turn("on");
    await expect(stateOf()).resolves.toBe("on");
    await turn("off");
    expect(bringBack.mock.calls).toEqual([[SESSION], [SESSION]]);
  });

  it("keeps a session off, reaps its claude and announces nothing", async () => {
    const processes = bed.module.get(ProcessService);
    await processes.start({
      owner: OWNER,
      command: FAKE_CLAUDE.path,
      args: [],
      cwd: "/work",
    });

    await turn("off");

    await expect(stateOf()).resolves.toBe("off");
    expect(processes.isOwnerLive(OWNER)).toBe(false);
    expect(seen).toEqual([]);
  });

  it("turns a session back on and announces it, for its task", async () => {
    await turn("off");

    await turn("on");

    await expect(stateOf()).resolves.toBe("on");
    expect(seen).toEqual([new SessionTurnedOnEvent(TASK)]);
  });
});
