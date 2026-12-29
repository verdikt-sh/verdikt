import { Module } from "@nestjs/common";
import type { TestingModule } from "@nestjs/testing";
import { CoreDatabaseModule } from "@repo/core/modules/database/database.module";
import {
  SESSION_DB,
  type SessionDb,
} from "@repo/core/modules/session/database/session.tables";
import { SessionRepository } from "@repo/core/modules/session/database/session/session.repository";
import {
  SESSION_REPOSITORY,
  type SessionRepositoryPort,
} from "@repo/core/modules/session/database/session/session.repository.port";
import { SessionAggregate } from "@repo/core/modules/session/domain/session/session.aggregate";
import { createCoreTestingModule } from "@repo/core/test-utils/core-testing";
import {
  startDatabaseUnderTest,
  testDatabaseKind,
} from "@repo/core/test-utils/database-under-test";
import { sqliteMigrations } from "@repo/db/sqlite/sqlite.migrations";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

@Module({
  providers: [
    CoreDatabaseModule.provideTables(SESSION_DB),
    { provide: SESSION_REPOSITORY, useClass: SessionRepository },
  ],
})
class SessionFixtureModule {}

const CREATED = new Date("2026-11-16T10:00:00.123Z");
const LATER = new Date("2026-11-16T10:05:00.456Z");
const TASK = "0190a3c2-7b1e-7c00-8000-000000000001";
const OTHER_TASK = "0190a3c2-7b1e-7c00-8000-000000000002";

function session(
  index: number,
  { taskId = TASK, at = CREATED }: { taskId?: string; at?: Date } = {},
): SessionAggregate {
  return SessionAggregate.create({
    id: `0190a3c2-7b1e-7c00-9000-00000000000${String(index)}`,
    taskId,
    conversationId: `4b1f6c1e-2c4d-4e5f-8a9b-00000000000${String(index)}`,
    prompt: `Session ${String(index)}`,
    model: "opus",
    effort: "xhigh",
    permissionMode: "full-access",
    fastMode: true,
    at,
  });
}

function idsOf(found: readonly SessionAggregate[]): string[] {
  return found.map(({ id }) => id).toSorted();
}

describe.runIf(testDatabaseKind() === "sqlite")(
  "SessionRepository, on SQLite only: the session table exists in the host's database alone",
  () => {
    let module: TestingModule;
    let sessions: SessionRepositoryPort;
    let db: SessionDb;

    beforeEach(async () => {
      const database = await startDatabaseUnderTest("sqlite");
      ({ module } = await createCoreTestingModule({
        dialect: database.dialect(),
        migrations: sqliteMigrations,
        imports: [SessionFixtureModule],
      }));
      sessions = module.get<symbol, SessionRepositoryPort>(SESSION_REPOSITORY);
      db = module.get<symbol, SessionDb>(SESSION_DB);
    });

    afterEach(async () => {
      await module.close();
    });

    it("gives back a saved session with its choices and its dates", async () => {
      await sessions.save(session(1));

      const found = await sessions.getById(session(1).id);

      expect(found).toEqual(session(1));
      expect(found?.fastMode).toBe(true);
      expect(found?.started).toBe(false);
      expect(found?.lastActiveAt).toEqual(CREATED);
      await expect(sessions.getById("unknown")).resolves.toBeNull();
    });

    it("writes a start and a turn over the saved session", async () => {
      const saved = session(1);
      await sessions.save(saved);

      saved.start(LATER);
      saved.turn("off", LATER);
      await sessions.save(saved);

      const found = await sessions.getById(saved.id);
      expect(found?.started).toBe(true);
      expect(found?.state).toBe("off");
      expect(found?.lastActiveAt).toEqual(LATER);
      expect(found?.updatedAt).toEqual(LATER);
      expect(found?.createdAt).toEqual(CREATED);
    });

    it("finds sessions by their ids, and every session of some conversations, archived or not", async () => {
      const archived = session(2);
      archived.archive(LATER);
      archived.converse(session(1).conversationId, LATER);
      await sessions.save([session(1), archived, session(3)]);

      expect(
        idsOf(await sessions.findByIds([session(3).id, "unknown"])),
      ).toEqual([session(3).id]);
      expect(
        idsOf(await sessions.findByConversations([session(1).conversationId])),
      ).toEqual([session(1).id, archived.id]);
      await expect(sessions.findByIds([])).resolves.toEqual([]);
      await expect(sessions.findByConversations([])).resolves.toEqual([]);
    });

    it("lists the sessions of some tasks, the most recently created first", async () => {
      await sessions.save([
        session(1),
        session(2, { at: LATER }),
        session(3, { taskId: OTHER_TASK }),
        session(4, { taskId: "0190a3c2-7b1e-7c00-8000-000000000003" }),
      ]);

      const found = await sessions.findByTasks([TASK, OTHER_TASK]);

      expect(found.map((one) => one.id)).toEqual([
        session(2).id,
        session(3).id,
        session(1).id,
      ]);
      await expect(sessions.findByTasks([])).resolves.toEqual([]);
      expect(await sessions.findAll()).toHaveLength(4);
    });

    it("gives back an archived session with its date, then restored without it", async () => {
      const saved = session(1);
      await sessions.save(saved);

      saved.archive(LATER);
      await sessions.save(saved);
      const archived = await sessions.getById(saved.id);
      expect(archived?.archivedAt).toEqual(LATER);
      expect(archived?.isArchived()).toBe(true);

      const restoredAt = new Date("2026-11-16T10:06:00.789Z");
      archived?.restore(restoredAt);
      await sessions.save(archived ?? saved);
      expect((await sessions.getById(saved.id))?.archivedAt).toBeNull();
    });

    it("leaves the archived sessions out of the sessions of some tasks, and keeps them in every session of those tasks", async () => {
      const archived = session(1);
      archived.archive(LATER);
      await sessions.save([
        archived,
        session(2),
        session(3, { taskId: OTHER_TASK }),
        session(4, { taskId: "0190a3c2-7b1e-7c00-8000-000000000003" }),
      ]);

      expect((await sessions.findByTasks([TASK])).map((one) => one.id)).toEqual(
        [session(2).id],
      );
      expect(
        (await sessions.findEveryByTasks([TASK, OTHER_TASK])).map(
          (one) => one.id,
        ),
      ).toEqual([session(3).id, session(2).id, session(1).id]);
      await expect(sessions.findEveryByTasks([])).resolves.toEqual([]);
    });

    it("lists the archived sessions apart by date of archive, the latest first, then by id", async () => {
      const first = session(1);
      const second = session(2);
      const third = session(3, { taskId: OTHER_TASK });
      first.archive(CREATED);
      second.archive(LATER);
      third.archive(LATER);
      await sessions.save([first, second, third, session(4)]);

      expect((await sessions.findArchived()).map((one) => one.id)).toEqual([
        session(2).id,
        session(3).id,
        session(1).id,
      ]);
    });

    it("keeps the date of an archived session when it turns them all off", async () => {
      const archived = session(1);
      archived.archive(CREATED);
      await sessions.save(archived);

      await sessions.turnEveryOff(LATER);

      const found = await sessions.getById(archived.id);
      expect(found?.state).toBe("off");
      expect(found?.archivedAt).toEqual(CREATED);
    });

    it("writes a status and the conversation Claude Code moved to over the saved session", async () => {
      const saved = session(1);
      await sessions.save(saved);
      const moved = "9d2c1b0a-1111-4222-8333-444455556666";

      saved.mark("unread", LATER);
      saved.converse(moved, LATER);
      await sessions.save(saved);

      const found = await sessions.getById(saved.id);
      expect(found?.status).toBe("unread");
      expect(found?.conversationId).toBe(moved);
    });

    it("saves a session with no unread mark, then writes its mark over the saved session beside its status", async () => {
      const saved = session(1);
      saved.mark("working", CREATED);
      await sessions.save(saved);
      expect((await sessions.getById(saved.id))?.markedUnread).toBe(false);

      saved.markUnread(true, LATER);
      await sessions.save(saved);

      const found = await sessions.getById(saved.id);
      expect(found?.markedUnread).toBe(true);
      expect(found?.status).toBe("working");
    });

    it("keeps the unread mark of every session when it turns them all off", async () => {
      const working = session(1);
      working.mark("working", CREATED);
      working.markUnread(true, CREATED);
      const idle = session(2);
      idle.markUnread(true, CREATED);
      const unmarked = session(3);
      unmarked.mark("working", CREATED);
      await sessions.save([working, idle, unmarked]);

      await sessions.turnEveryOff(LATER);

      const found = await Promise.all(
        [working, idle, unmarked].map((one) => sessions.getById(one.id)),
      );
      expect(found.map((one) => [one?.status, one?.markedUnread])).toEqual([
        ["idle", true],
        ["idle", true],
        ["idle", false],
      ]);
    });

    it("keeps no conversation file for a new session, then writes the one Claude Code reported over the saved session", async () => {
      const saved = session(1);
      await sessions.save(saved);
      const file = "/home/.claude/projects/-work/4b1f6c1e.jsonl";

      expect((await sessions.getById(saved.id))?.conversationFile).toBeNull();
      saved.locate(file, LATER);
      await sessions.save(saved);

      expect((await sessions.getById(saved.id))?.conversationFile).toBe(file);
    });

    it("writes a short title over the saved session", async () => {
      const saved = session(1);
      await sessions.save(saved);

      saved.shorten("Short title", LATER);
      await sessions.save(saved);

      expect((await sessions.getById(saved.id))?.title).toBe("Short title");
    });

    it("writes a step start over the saved session, then the prompt it consumed", async () => {
      const saved = session(1);
      await sessions.save(saved);

      saved.prepareStep(
        {
          seq: 1,
          title: null,
          prompt: "/implement add a button",
          agent: "claude",
          model: "sonnet",
          effort: "low",
          instruction: "End with the marker.",
          conversation: { kind: "new" },
          environment: {},
        },
        LATER,
      );
      await sessions.save(saved);
      const stepped = await sessions.getById(saved.id);
      saved.consumePrompt(LATER);
      await sessions.save(saved);

      expect(stepped?.pendingPrompt).toBe("/implement add a button");
      expect([
        stepped?.model,
        stepped?.effort,
        stepped?.stepInstruction,
        stepped?.stepIndex,
      ]).toEqual(["sonnet", "low", "End with the marker.", 1]);
      expect((await sessions.getById(saved.id))?.pendingPrompt).toBeNull();
    });

    it("writes the agent a step runs over the saved session", async () => {
      const saved = session(1);
      await sessions.save(saved);

      saved.prepareStep(
        {
          seq: 1,
          title: null,
          prompt: "Review the change",
          agent: "codex",
          model: "default",
          effort: "low",
          instruction: null,
          conversation: { kind: "new" },
          environment: {},
        },
        LATER,
      );
      await sessions.save(saved);

      expect(session(1).agent).toBe("claude");
      expect((await sessions.getById(saved.id))?.agent).toBe("codex");
    });

    it("puts a session working or waiting for input back to idle when it turns them all off, and keeps unread and failed", async () => {
      const statuses = ["working", "needs-input", "unread", "failed"] as const;
      const saved = statuses.map((status, index) => {
        const one = session(index + 1);
        one.mark(status, CREATED);
        return one;
      });
      await sessions.save(saved);

      await sessions.turnEveryOff(LATER);

      const found = await Promise.all(
        saved.map((one) => sessions.getById(one.id)),
      );
      expect(found.map((one) => one?.status)).toEqual([
        "idle",
        "idle",
        "unread",
        "failed",
      ]);
    });

    it("turns every session that is on off at once, and leaves the others as they were", async () => {
      const off = session(2);
      off.turn("off", CREATED);
      await sessions.save([session(1), off]);

      await sessions.turnEveryOff(LATER);

      const [first, second] = await Promise.all([
        sessions.getById(session(1).id),
        sessions.getById(off.id),
      ]);
      expect(first?.state).toBe("off");
      expect(first?.updatedAt).toEqual(LATER);
      expect(second?.updatedAt).toEqual(CREATED);
    });

    it("refuses a status it does not know", async () => {
      await sessions.save(session(1));

      await expect(
        db
          .updateTable("session")
          .set({ status: "thinking" as "idle" })
          .execute(),
      ).rejects.toThrow(/CHECK/u);
    });

    it("keeps a second session on the same conversation, the conversation it resumes, and refuses a state it does not know", async () => {
      await sessions.save(session(1));
      const reusing = SessionAggregate.create({
        id: "0190a3c2-7b1e-7c00-9000-000000000009",
        taskId: TASK,
        conversationId: "0190a3c2-7b1e-7c00-9000-0000000000c9",
        prompt: "/review",
        model: "opus",
        effort: "high",
        permissionMode: "own",
        fastMode: false,
        at: CREATED,
      });
      reusing.resumeConversation(
        { kind: "reuse", conversationId: session(1).conversationId },
        CREATED,
      );

      await sessions.save(reusing);

      const found = await sessions.getById(reusing.id);
      expect([found?.conversationId, found?.resumedConversationId]).toEqual([
        session(1).conversationId,
        session(1).conversationId,
      ]);
      await expect(
        db
          .updateTable("session")
          .set({ state: "paused" as "on" })
          .execute(),
      ).rejects.toThrow(/CHECK/u);
    });

    it("deletes a session, and tells when there was none", async () => {
      await sessions.save(session(1));

      await expect(sessions.delete(session(1))).resolves.toBe(true);
      await expect(sessions.delete(session(1))).resolves.toBe(false);
    });
  },
);
