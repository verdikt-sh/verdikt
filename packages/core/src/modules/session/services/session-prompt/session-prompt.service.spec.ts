import { ArchiveSessionCommand } from "@repo/core/modules/session/commands/archive-session/archive-session.command";
import { CreateSessionCommand } from "@repo/core/modules/session/commands/create-session/create-session.command";
import { SessionService } from "@repo/core/modules/session/session.service";
import {
  bootTaskCreation,
  type TaskCreationBed,
} from "@repo/core/test-utils/task-creation-testing";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

const TASK = "0190a3c2-7b1e-7c00-8000-000000000001";
const OTHER_TASK = "0190a3c2-7b1e-7c00-8000-000000000002";

function sessionIdOf(index: number): string {
  return `0190a3c2-7b1e-7c00-9000-${String(index).padStart(12, "0")}`;
}

describe("SessionService.firstPromptOf", () => {
  let bed: TaskCreationBed;

  beforeEach(async () => {
    bed = await bootTaskCreation();
  });

  afterEach(async () => {
    await bed.module.close();
  });

  async function created(index: number, prompt: string): Promise<void> {
    await bed.commands.execute(
      new CreateSessionCommand({
        id: sessionIdOf(index),
        taskId: TASK,
        prompt,
        agent: null,
        model: "opus",
        effort: "high",
        permissionMode: "own",
        fastMode: false,
      }),
    );
    bed.clock.advance(1000);
  }

  it("reads the prompt of the task's first session, even once it is archived", async () => {
    await created(9, "Fix the login\n\nIt fails on Safari.");
    await created(1, "Write the tests");
    await bed.commands.execute(
      new ArchiveSessionCommand({ sessionId: sessionIdOf(9) }),
    );

    await expect(
      bed.module.get(SessionService).firstPromptOf(TASK),
    ).resolves.toBe("Fix the login\n\nIt fails on Safari.");
  });

  it("reads nothing for a task without a session", async () => {
    await created(1, "Write the tests");

    await expect(
      bed.module.get(SessionService).firstPromptOf(OTHER_TASK),
    ).resolves.toBeNull();
  });
});
