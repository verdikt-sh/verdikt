import { ArgumentInvalidException } from "@repo/core/libs/exceptions/exception";
import { CreateSessionCommand } from "@repo/core/modules/session/commands/create-session/create-session.command";
import { MarkSessionReadCommand } from "@repo/core/modules/session/commands/mark-session-read/mark-session-read.command";
import { MarkSessionUnreadCommand } from "@repo/core/modules/session/commands/mark-session-unread/mark-session-unread.command";
import {
  SESSION_REPOSITORY,
  type SessionRepositoryPort,
} from "@repo/core/modules/session/database/session/session.repository.port";
import { SessionStatusService } from "@repo/core/modules/session/services/session-status/session-status.service";
import { SessionWriteService } from "@repo/core/modules/session/services/session-write/session-write.service";
import { SessionService } from "@repo/core/modules/session/session.service";
import {
  bootTaskCreation,
  type TaskCreationBed,
} from "@repo/core/test-utils/task-creation-testing";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

const TASK = "0190a3c2-7b1e-7c00-8000-000000000001";
const SESSION = "0190a3c2-7b1e-7c00-9000-000000000001";
const UNKNOWN = "0190a3c2-7b1e-7c00-9000-0000000000ff";

describe("MarkSessionReadCommandHandler", () => {
  let bed: TaskCreationBed;
  let sessions: SessionService;
  let repository: SessionRepositoryPort;

  beforeEach(async () => {
    bed = await bootTaskCreation();
    sessions = bed.module.get(SessionService);
    repository = bed.module.get<symbol, SessionRepositoryPort>(
      SESSION_REPOSITORY,
    );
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

  function markUnread(sessionId: string): Promise<void> {
    return bed.commands.execute(new MarkSessionUnreadCommand({ sessionId }));
  }

  function markRead(sessionId: string): Promise<void> {
    return bed.commands.execute(new MarkSessionReadCommand({ sessionId }));
  }

  async function shown(): Promise<unknown> {
    const found = await sessions.forTasks([TASK]);
    const session = found.get(TASK)?.[0];
    return { status: session?.status, markedUnread: session?.markedUnread };
  }

  async function stored(): Promise<unknown> {
    const session = await repository.getById(SESSION);
    return { status: session?.status, markedUnread: session?.markedUnread };
  }

  it("clears the mark a user set", async () => {
    await markUnread(SESSION);

    await markRead(SESSION);

    const read = { status: "idle", markedUnread: false };
    await expect(shown()).resolves.toEqual(read);
    await expect(stored()).resolves.toEqual(read);
  });

  it("clears an unread reply, and leaves the viewed session alone", async () => {
    const status = bed.module.get(SessionStatusService);
    await bed.module
      .get(SessionWriteService)
      .run(SESSION, (queued) => status.started(queued));
    await bed.module.get(SessionWriteService).run(SESSION, async (queued) => {
      await status.wentOn(queued);
      await status.settled(queued, "done");
    });

    await markRead(SESSION);

    await expect(shown()).resolves.toMatchObject({ status: "idle" });
  });

  it("refuses a session it does not have", async () => {
    await expect(markRead(UNKNOWN)).rejects.toBeInstanceOf(
      ArgumentInvalidException,
    );
  });
});
