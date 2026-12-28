import { ofType } from "@nestjs/cqrs";
import { ArgumentInvalidException } from "@repo/core/libs/exceptions/exception";
import { CreateSessionCommand } from "@repo/core/modules/session/commands/create-session/create-session.command";
import { RenameSessionCommand } from "@repo/core/modules/session/commands/rename-session/rename-session.command";
import { SessionTitledEvent } from "@repo/core/modules/session/domain/session/session-titled.event";
import { SessionService } from "@repo/core/modules/session/session.service";
import {
  bootTaskCreation,
  type TaskCreationBed,
} from "@repo/core/test-utils/task-creation-testing";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

const TASK = "0190a3c2-7b1e-7c00-8000-000000000001";
const SESSION = "0190a3c2-7b1e-7c00-9000-000000000001";

describe("RenameSessionCommandHandler", () => {
  let bed: TaskCreationBed;
  let titled: SessionTitledEvent[];

  beforeEach(async () => {
    bed = await bootTaskCreation();
    await bed.commands.execute(
      new CreateSessionCommand({
        id: SESSION,
        taskId: TASK,
        prompt: "Fix the login\nIt fails on Safari.",
        agent: null,
        model: "opus",
        effort: "high",
        permissionMode: "own",
        fastMode: false,
      }),
    );
    titled = [];
    bed.events.pipe(ofType(SessionTitledEvent)).subscribe((event) => {
      titled.push(event);
    });
  });

  afterEach(async () => {
    await bed.module.close();
  });

  function rename(sessionId: string, title: string): Promise<void> {
    return bed.commands.execute(new RenameSessionCommand({ sessionId, title }));
  }

  async function titleOf(): Promise<string | undefined> {
    const found = await bed.module.get(SessionService).forTasks([TASK]);
    return found.get(TASK)?.[0]?.title;
  }

  it("keeps the new title by the rule of a title, and announces no short title", async () => {
    await rename(SESSION, `Login on Safari${"!".repeat(130)}\nmore`);

    await expect(titleOf()).resolves.toBe(`Login on Safari${"!".repeat(104)}…`);
    expect(titled).toEqual([]);
  });

  it("changes nothing for an empty title", async () => {
    await rename(SESSION, "   ");

    await expect(titleOf()).resolves.toBe("Fix the login");
  });

  it("refuses a session it does not have", async () => {
    await expect(
      rename("0190a3c2-7b1e-7c00-9000-0000000000ff", "Login"),
    ).rejects.toBeInstanceOf(ArgumentInvalidException);
    await expect(titleOf()).resolves.toBe("Fix the login");
  });
});
