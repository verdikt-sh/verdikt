import { lineCount } from "@repo/core/libs/text/line-count";
import { CreateSessionCommand } from "@repo/core/modules/session/commands/create-session/create-session.command";
import { GetAgentInstructionQuery } from "@repo/core/modules/session/queries/get-agent-instruction/get-agent-instruction.query";
import { SessionService } from "@repo/core/modules/session/session.service";
import {
  bootTaskCreation,
  type TaskCreationBed,
} from "@repo/core/test-utils/task-creation-testing";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

const TASK = "0190a3c2-7b1e-7c00-8000-000000000001";
const SESSION = "0190a3c2-7b1e-7c00-9000-000000000001";

describe("GetAgentInstructionQueryHandler", () => {
  let bed: TaskCreationBed;

  beforeEach(async () => {
    bed = await bootTaskCreation();
  });

  afterEach(async () => {
    await bed.module.close();
  });

  it("answers the text every start appends to Claude Code's system prompt", async () => {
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
    const { args } = await bed.module.get(SessionService).startOf(SESSION);

    const instruction = await bed.queries.execute(
      new GetAgentInstructionQuery(),
    );

    const text = args[args.indexOf("--append-system-prompt") + 1] ?? "";
    expect(instruction).toEqual({
      text,
      lines: lineCount(text),
    });
    expect(instruction.text).toMatch(
      /^You are running inside Verdikt, in the worktree of one task\.\n/u,
    );
  });
});
