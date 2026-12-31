import { ArgumentInvalidException } from "@repo/core/libs/exceptions/exception";
import { CreateSessionCommand } from "@repo/core/modules/session/commands/create-session/create-session.command";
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
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const TASK = "0190a3c2-7b1e-7c00-8000-000000000001";
const SESSION = "0190a3c2-7b1e-7c00-9000-000000000001";
const UNKNOWN = "0190a3c2-7b1e-7c00-9000-0000000000ff";

describe("MarkSessionUnreadCommandHandler", () => {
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

  async function shown(): Promise<unknown> {
    const found = await sessions.forTasks([TASK]);
    const session = found.get(TASK)?.[0];
    return { status: session?.status, markedUnread: session?.markedUnread };
  }

  async function stored(): Promise<unknown> {
    const session = await repository.getById(SESSION);
    return { status: session?.status, markedUnread: session?.markedUnread };
  }

  function prompted(): Promise<unknown> {
    return bed.module.get(SessionWriteService).run(SESSION, (queued) =>
      bed.module.get(SessionStatusService).report(queued, {
        event: "prompt-submitted",
        ask: null,
        facts: {
          permissionMode: null,
          conversationId: null,
          conversationFile: null,
          conversationCleared: false,
          toolUseId: null,
          toolName: null,
          toolInputDigest: null,
          agentId: null,
          asksUser: false,
          waitsForUser: false,
          interrupted: false,
          writtenFile: null,
          lastAssistantMessage: null,
          signInCommand: null,
          promptId: null,
          skillCall: null,
          typedSkills: [],
          switchedModel: null,
          effortLevel: null,
          workflowRunId: null,
          workflowScriptPath: null,
          workflowRunning: false,
        },
      }),
    );
  }

  it("marks an idle session, whose status stays idle", async () => {
    await expect(shown()).resolves.toEqual({
      status: "idle",
      markedUnread: false,
    });

    await markUnread(SESSION);

    await expect(shown()).resolves.toEqual({
      status: "idle",
      markedUnread: true,
    });
    await expect(stored()).resolves.toEqual({
      status: "idle",
      markedUnread: true,
    });
  });

  it("marks a working session, which keeps working", async () => {
    await prompted();

    await markUnread(SESSION);

    await expect(shown()).resolves.toEqual({
      status: "working",
      markedUnread: true,
    });
    await expect(stored()).resolves.toEqual({
      status: "working",
      markedUnread: true,
    });
  });

  it("pushes the change to the stream before it is written", async () => {
    const stream = sessions.watchStatuses({});
    await stream.next();
    vi.spyOn(repository, "save").mockRejectedValueOnce(new Error("disk full"));

    const next = stream.next();
    await expect(markUnread(SESSION)).rejects.toThrow("disk full");

    await expect(next).resolves.toEqual({
      done: false,
      value: {
        changes: [
          {
            sessionId: SESSION,
            status: "idle",
            markedUnread: true,
            silent: false,
          },
        ],
      },
    });
    await stream.return(undefined);
  });

  it("keeps the mark of a working session when the host starts again, its status back to idle", async () => {
    await prompted();
    await markUnread(SESSION);

    await sessions.onApplicationBootstrap();

    await expect(stored()).resolves.toEqual({
      status: "idle",
      markedUnread: true,
    });
  });

  it("marks a session that is off", async () => {
    await sessions.onApplicationBootstrap();
    const found = await sessions.forTasks([TASK]);
    expect(found.get(TASK)?.[0]?.state).toBe("off");

    await markUnread(SESSION);

    await expect(shown()).resolves.toEqual({
      status: "idle",
      markedUnread: true,
    });
  });

  it("refuses a session it does not have", async () => {
    await expect(markUnread(UNKNOWN)).rejects.toBeInstanceOf(
      ArgumentInvalidException,
    );
  });
});
