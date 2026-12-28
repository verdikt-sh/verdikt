import { ofType } from "@nestjs/cqrs";
import { CreateSessionCommand } from "@repo/core/modules/session/commands/create-session/create-session.command";
import { SessionTurnedOnEvent } from "@repo/core/modules/session/domain/session/session-turned-on.event";
import { SessionService } from "@repo/core/modules/session/session.service";
import {
  bootTaskCreation,
  type TaskCreationBed,
} from "@repo/core/test-utils/task-creation-testing";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

const TASK = "0190a3c2-7b1e-7c00-8000-000000000001";
const SESSION = "0190a3c2-7b1e-7c00-9000-000000000001";

describe("CreateSessionCommandHandler", () => {
  let bed: TaskCreationBed;
  let seen: SessionTurnedOnEvent[];

  beforeEach(async () => {
    bed = await bootTaskCreation();
    seen = [];
    bed.events.pipe(ofType(SessionTurnedOnEvent)).subscribe((event) => {
      seen.push(event);
    });
  });

  afterEach(async () => {
    await bed.module.close();
  });

  it("keeps the session with its choices and announces it on, for its task", async () => {
    const created = await bed.commands.execute(
      new CreateSessionCommand({
        id: SESSION,
        taskId: TASK,
        prompt: "Write the tests",
        agent: null,
        model: "haiku",
        effort: "low",
        permissionMode: "auto",
        fastMode: false,
      }),
    );

    expect(created).toEqual({
      id: SESSION,
      agent: "claude",
      title: "Write the tests",
      status: "idle",
      markedUnread: false,
      state: "on",
      lastActiveAt: bed.clock.now(),
      conversationMissing: false,
    });
    expect(seen).toEqual([new SessionTurnedOnEvent(TASK)]);
    const start = await bed.module.get(SessionService).startOf(SESSION);
    expect(start.args).toEqual([
      "--session-id",
      expect.any(String),
      "--permission-mode",
      "auto",
      "--model",
      "haiku",
      "--settings",
      expect.stringContaining('"hooks":'),
      "--append-system-prompt",
      expect.stringMatching(/^You are running inside Verdikt/u),
      "--",
      "Write the tests",
    ]);
  });
});
