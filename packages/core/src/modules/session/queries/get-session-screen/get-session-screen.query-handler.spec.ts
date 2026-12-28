import { CreateSessionCommand } from "@repo/core/modules/session/commands/create-session/create-session.command";
import { GetSessionScreenQuery } from "@repo/core/modules/session/queries/get-session-screen/get-session-screen.query";
import { SessionService } from "@repo/core/modules/session/session.service";
import {
  bootTaskCreation,
  type TaskCreationBed,
} from "@repo/core/test-utils/task-creation-testing";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

const TASK = "0190a3c2-7b1e-7c00-8000-000000000001";
const SESSION = "0190a3c2-7b1e-7c00-9000-000000000001";

describe("GetSessionScreenQueryHandler", () => {
  let bed: TaskCreationBed;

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
  });

  afterEach(async () => {
    await bed.module.close();
  });

  it("answers nothing for a session whose last screen was never kept", async () => {
    await expect(
      bed.queries.execute(new GetSessionScreenQuery({ sessionId: SESSION })),
    ).resolves.toBeNull();
  });

  it("answers the last screen kept of a session", async () => {
    await bed.module.get(SessionService).keepScreen(SESSION, "Done.\r\n$ ");

    await expect(
      bed.queries.execute(new GetSessionScreenQuery({ sessionId: SESSION })),
    ).resolves.toEqual({ screen: "Done.\r\n$ " });
  });
});
