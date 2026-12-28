import { ArgumentInvalidException } from "@repo/core/libs/exceptions/exception";
import { ProcessService } from "@repo/core/modules/process/process.service";
import { ArchiveSessionCommand } from "@repo/core/modules/session/commands/archive-session/archive-session.command";
import { CreateSessionCommand } from "@repo/core/modules/session/commands/create-session/create-session.command";
import {
  SESSION_REPOSITORY,
  type SessionRepositoryPort,
} from "@repo/core/modules/session/database/session/session.repository.port";
import { SessionOffException } from "@repo/core/modules/session/domain/session/session.exceptions";
import { SessionService } from "@repo/core/modules/session/session.service";
import {
  bootTaskCreation,
  FAKE_CLAUDE,
  type TaskCreationBed,
} from "@repo/core/test-utils/task-creation-testing";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

const TASK = "0190a3c2-7b1e-7c00-8000-000000000001";
const SESSION = "0190a3c2-7b1e-7c00-9000-000000000001";
const UNKNOWN = "0190a3c2-7b1e-7c00-9000-0000000000ff";
const OWNER = { kind: "session", id: SESSION } as const;
const CONVERSATION = "9d2c1b0a-1111-4222-8333-444455556666";
const CONVERSATION_FILE = `/Users/ada/.claude/projects/-work/${CONVERSATION}.jsonl`;

describe("ArchiveSessionCommandHandler", () => {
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

  function archive(sessionId: string): Promise<void> {
    return bed.commands.execute(new ArchiveSessionCommand({ sessionId }));
  }

  it("moves the session to the archived sessions, turns it off and reaps its claude", async () => {
    const processes = bed.module.get(ProcessService);
    await processes.start({
      owner: OWNER,
      command: FAKE_CLAUDE.path,
      args: [],
      cwd: "/work",
    });
    const sessions = bed.module.get(SessionService);

    await archive(SESSION);

    expect(processes.isOwnerLive(OWNER)).toBe(false);
    await expect(sessions.forTasks([TASK])).resolves.toEqual(new Map());
    await expect(sessions.archived()).resolves.toMatchObject([
      { id: SESSION, taskId: TASK },
    ]);
  });

  it("leaves no claude alive when a turn on and a start arrive while it archives", async () => {
    const processes = bed.module.get(ProcessService);
    const sessions = bed.module.get(SessionService);

    const archiving = archive(SESSION);
    const turning = sessions.turn(SESSION, "on");
    const starting = sessions
      .start({ sessionId: SESSION }, () =>
        processes.start({
          owner: OWNER,
          command: FAKE_CLAUDE.path,
          args: [],
          cwd: "/work",
        }),
      )
      .catch((error: unknown) => error);
    await Promise.all([archiving, turning]);

    await expect(starting).resolves.toBeInstanceOf(SessionOffException);
    expect(processes.isOwnerLive(OWNER)).toBe(false);
    const repository = bed.module.get<symbol, SessionRepositoryPort>(
      SESSION_REPOSITORY,
    );
    await expect(repository.getById(SESSION)).resolves.toMatchObject({
      state: "off",
      archivedAt: bed.clock.now(),
    });
  });

  it("keeps the conversation of the session it archives", async () => {
    const repository = bed.module.get<symbol, SessionRepositoryPort>(
      SESSION_REPOSITORY,
    );
    const session = await repository.getById(SESSION);
    if (session === null) throw new Error("the session was not created");
    session.converse(CONVERSATION, bed.clock.now());
    session.locate(CONVERSATION_FILE, bed.clock.now());
    await repository.save(session);

    await archive(SESSION);

    await expect(repository.getById(SESSION)).resolves.toMatchObject({
      conversationId: CONVERSATION,
      conversationFile: CONVERSATION_FILE,
      archivedAt: bed.clock.now(),
    });
  });

  it("refuses a session it does not know", async () => {
    await expect(archive(UNKNOWN)).rejects.toBeInstanceOf(
      ArgumentInvalidException,
    );
  });
});
