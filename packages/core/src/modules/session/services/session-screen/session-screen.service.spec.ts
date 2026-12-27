import { InMemoryTranscriptAdapter } from "@repo/core/modules/session/adapters/transcript/in-memory-transcript.adapter";
import { TRANSCRIPT_PORT } from "@repo/core/modules/session/adapters/transcript/transcript.port";
import { SESSION_SCREEN_REPOSITORY } from "@repo/core/modules/session/database/session-screen/session-screen.repository.port";
import {
  SESSION_REPOSITORY,
  type SessionRepositoryPort,
} from "@repo/core/modules/session/database/session/session.repository.port";
import {
  type NewSession,
  SessionService,
} from "@repo/core/modules/session/session.service";
import { archiveSession } from "@repo/core/test-utils/archive-testing";
import {
  bootTaskCreation,
  type TaskCreationBed,
} from "@repo/core/test-utils/task-creation-testing";
import { afterEach, describe, expect, it } from "vitest";

const TASK = "0190a3c2-7b1e-7c00-8000-000000000001";
const OTHER_TASK = "0190a3c2-7b1e-7c00-8000-000000000002";
const FIRST = "0190a3c2-7b1e-7c00-9000-000000000001";
const SECOND = "0190a3c2-7b1e-7c00-9000-000000000002";
const THIRD = "0190a3c2-7b1e-7c00-9000-000000000003";
const UNKNOWN = "0190a3c2-7b1e-7c00-9000-0000000000ff";
const MAX_CHARS = 256 * 1024;
const FILE = "/home/ada/.claude/projects/app/conversation.jsonl";

function newSession(input: Partial<NewSession> = {}): NewSession {
  return {
    id: FIRST,
    taskId: TASK,
    prompt: "Fix the login",
    model: "opus",
    effort: "high",
    permissionMode: "own",
    fastMode: false,
    ...input,
  };
}

describe("SessionService keeping the last screen of a session", () => {
  let bed: TaskCreationBed;
  let sessions: SessionService;

  async function boot(
    overrides: { provide: symbol; useValue: unknown }[] = [],
  ): Promise<void> {
    bed = await bootTaskCreation({ overrides });
    sessions = bed.module.get(SessionService);
  }

  afterEach(async () => {
    await bed.module.close();
  });

  it("keeps the last screen of a session and gives it back, the latest one only", async () => {
    await boot();
    await sessions.create(newSession());

    await sessions.keepScreen(FIRST, "first run");
    await sessions.keepScreen(FIRST, "$ claude\nDone.");

    await expect(sessions.lastScreen(FIRST)).resolves.toBe("$ claude\nDone.");
    await expect(sessions.lastScreen(SECOND)).resolves.toBeNull();
  });

  it("keeps a screen at the size limit and nothing past it, the screen kept before staying", async () => {
    await boot();
    await sessions.create(newSession());
    await sessions.create(newSession({ id: SECOND }));
    await sessions.keepScreen(SECOND, "earlier");

    await sessions.keepScreen(FIRST, "x".repeat(MAX_CHARS));
    await sessions.keepScreen(SECOND, "x".repeat(MAX_CHARS + 1));

    expect((await sessions.lastScreen(FIRST))?.length).toBe(MAX_CHARS);
    await expect(sessions.lastScreen(SECOND)).resolves.toBe("earlier");
  });

  it("keeps nothing for a session it does not know, nor for an archived one", async () => {
    await boot();
    await sessions.create(newSession());
    await archiveSession(bed.module, { sessionId: FIRST, at: bed.clock.now() });

    await sessions.keepScreen(FIRST, "after the archive");
    await sessions.keepScreen(UNKNOWN, "of no session");

    await expect(sessions.lastScreen(FIRST)).resolves.toBeNull();
    await expect(sessions.lastScreen(UNKNOWN)).resolves.toBeNull();
  });

  it("forgets the screen of a session it archives, and keeps the other sessions' screens", async () => {
    await boot();
    await sessions.create(newSession());
    await sessions.create(newSession({ id: SECOND }));
    await sessions.keepScreen(FIRST, "one");
    await sessions.keepScreen(SECOND, "two");

    await sessions.archive(FIRST);

    await expect(sessions.lastScreen(FIRST)).resolves.toBeNull();
    await expect(sessions.lastScreen(SECOND)).resolves.toBe("two");
  });

  it("forgets the screens of every session of a task, and only of that task", async () => {
    await boot();
    await sessions.create(newSession());
    await sessions.create(newSession({ id: SECOND }));
    await sessions.create(newSession({ id: THIRD, taskId: OTHER_TASK }));
    await sessions.keepScreen(FIRST, "one");
    await sessions.keepScreen(SECOND, "two");
    await sessions.keepScreen(THIRD, "three");

    await sessions.forgetScreens(TASK);

    await expect(sessions.lastScreen(FIRST)).resolves.toBeNull();
    await expect(sessions.lastScreen(SECOND)).resolves.toBeNull();
    await expect(sessions.lastScreen(THIRD)).resolves.toBe("three");
  });

  async function converse(): Promise<void> {
    const transcript = bed.module.get<InMemoryTranscriptAdapter>(
      TRANSCRIPT_PORT,
      { strict: false },
    );
    for (const [type, content] of [
      ["user", "Fix the login"],
      ["assistant", "Done."],
    ]) {
      transcript.append(
        FILE,
        `${JSON.stringify({ type, message: { content } })}\n`,
      );
    }
    const stored = bed.module.get<SessionRepositoryPort>(SESSION_REPOSITORY);
    const session = await stored.getById(FIRST);
    if (session === null) throw new Error("the session was not created");
    session.locate(FILE, bed.clock.now());
    await stored.save(session);
  }

  it("shows the end of the conversation of a session whose last screen was never kept, and its last screen once there is one", async () => {
    await boot();
    await sessions.create(newSession());
    await converse();

    await expect(sessions.lastScreen(FIRST)).resolves.toBe(
      "\u001B[1m❯ Fix the login\u001B[0m\r\n\r\n⏺ Done.\u001B[0m",
    );
    await sessions.keepScreen(FIRST, "the screen");
    await expect(sessions.lastScreen(FIRST)).resolves.toBe("the screen");
  });

  it("shows the end of the conversation over a blank screen an earlier version kept", async () => {
    await boot();
    await sessions.create(newSession());
    await converse();

    await sessions.keepScreen(FIRST, "\u001B[0m\r\n  \u001B[2;1H");

    await expect(sessions.lastScreen(FIRST)).resolves.toContain("⏺ Done.");
  });

  it("shows the downloaded conversation only when the file of Claude Code is gone", async () => {
    await boot();
    await sessions.create(newSession());
    await converse();
    const asked: string[] = [];
    const transcript = bed.module.get<InMemoryTranscriptAdapter>(
      TRANSCRIPT_PORT,
      { strict: false },
    );
    transcript.append(
      "/downloads/copy.jsonl",
      `${JSON.stringify({ type: "assistant", message: { content: "From the server." } })}\n`,
    );
    sessions.showDownloadsOf({
      fileOf: (sessionId) => {
        asked.push(sessionId);
        return Promise.resolve("/downloads/copy.jsonl");
      },
      bringBack: () => Promise.resolve("gone"),
    });

    await expect(sessions.lastScreen(FIRST)).resolves.toContain("⏺ Done.");
    expect(asked).toEqual([]);

    const stored = bed.module.get<SessionRepositoryPort>(SESSION_REPOSITORY);
    const session = await stored.getById(FIRST);
    session?.locate("/gone.jsonl", bed.clock.now());
    if (session !== null) await stored.save(session);

    await expect(sessions.lastScreen(FIRST)).resolves.toContain(
      "⏺ From the server.",
    );
  });

  it("shows nothing for a session whose conversation cannot be read, and logs why", async () => {
    await boot([
      {
        provide: TRANSCRIPT_PORT,
        useValue: {
          linesFrom: () => Promise.resolve([]),
          lastLines: () => Promise.reject(new Error("no access")),
          append: () => undefined,
        },
      },
    ]);
    await sessions.create(newSession());
    await converse();

    await expect(sessions.lastScreen(FIRST)).resolves.toBeNull();

    expect(bed.logger.messages("warn")).toContain(
      "the conversation of a session could not be shown",
    );
  });

  it("never throws when a screen cannot be kept, and logs why", async () => {
    await boot([
      {
        provide: SESSION_SCREEN_REPOSITORY,
        useValue: {
          save: () => Promise.reject(new Error("disk full")),
        },
      },
    ]);
    await sessions.create(newSession());

    await expect(sessions.keepScreen(FIRST, "lost")).resolves.toBeUndefined();

    expect(
      bed.logger.entries
        .filter((entry) => entry.level === "error")
        .map((entry) => entry.message),
    ).toEqual(["the last screen of a session could not be kept"]);
  });
});
