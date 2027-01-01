import { setImmediate } from "node:timers/promises";

import { EventBus } from "@nestjs/cqrs";
import {
  CONVERSATION_STORE_PORT,
  type BroughtConversation,
  type ConversationCopy,
  type ConversationEndRead,
  type ConversationPlace,
  type ConversationStorePort,
  type KeptConversation,
  type KeptRead,
  type LocatedConversation,
} from "@repo/core/modules/session/adapters/conversation-store/conversation-store.port";
import { InMemoryConversationStoreAdapter } from "@repo/core/modules/session/adapters/conversation-store/in-memory-conversation-store.adapter";
import {
  SESSION_REPOSITORY,
  type SessionRepositoryPort,
} from "@repo/core/modules/session/database/session/session.repository.port";
import { ConversationKeptEvent } from "@repo/core/modules/session/domain/session/conversation-kept.event";
import type { SessionAggregate } from "@repo/core/modules/session/domain/session/session.aggregate";
import { SessionConversationNotFoundException } from "@repo/core/modules/session/domain/session/session.exceptions";
import { SessionConversationService } from "@repo/core/modules/session/services/session-conversation/session-conversation.service";
import { SessionWriteService } from "@repo/core/modules/session/services/session-write/session-write.service";
import { SessionService } from "@repo/core/modules/session/session.service";
import {
  besideClaude,
  conversationsOfAgent,
} from "@repo/core/test-utils/agent-testing";
import {
  FakeShellEnvironmentAdapter,
  SHELL_ENVIRONMENT_PORT,
} from "@repo/core/test-utils/fake-adapters";
import {
  bootTaskCreation,
  FAKE_GIT,
  type TaskCreationBed,
} from "@repo/core/test-utils/task-creation-testing";
import { afterEach, describe, expect, it, vi } from "vitest";

const TASK = "0190a3c2-7b1e-7c00-8000-000000000001";
const SESSION = "0190a3c2-7b1e-7c00-9000-000000000001";
const CONVERSATION = "4b1f6c1e-2c4d-4e5f-8a9b-0c1d2e3f4a5b";
const PROJECT = "/home/fake/.claude/projects/-work-repo";
const PLACE: ConversationPlace = {
  conversationId: CONVERSATION,
  file: `${PROJECT}/${CONVERSATION}.jsonl`,
};
const FIVE_MINUTES = 5 * 60 * 1000;

class GatedStore implements ConversationStorePort {
  public readonly kept: ConversationPlace[] = [];
  public readonly instants: Date[] = [];
  private gate = Promise.withResolvers<KeptConversation>();

  public constructor(
    private readonly memory: InMemoryConversationStoreAdapter,
  ) {}

  public keep(
    _sessionId: string,
    { place, at }: ConversationCopy,
  ): Promise<KeptConversation> {
    this.kept.push(place);
    this.instants.push(at);
    return this.gate.promise;
  }

  public get leaving() {
    return this.memory.leaving;
  }

  public copies() {
    return this.memory.copies();
  }

  public drop(sessionIds: readonly string[]) {
    return this.memory.drop(sessionIds);
  }

  public open(): void {
    this.gate.resolve("kept");
    this.gate = Promise.withResolvers<KeptConversation>();
  }

  public putBack(sessionId: string, place: LocatedConversation) {
    return this.memory.putBack(sessionId, place);
  }

  public unpack(sessionId: string, to: ConversationPlace) {
    return this.memory.unpack(sessionId, to);
  }

  public carry(): Promise<void> {
    return Promise.resolve();
  }

  public putBackFrom(from: BroughtConversation, place: LocatedConversation) {
    return this.memory.putBackFrom(from, place);
  }

  public isWhole(sessionId: string, place: LocatedConversation) {
    return this.memory.isWhole(sessionId, place);
  }

  public keptWhole(sessionId: string, conversationId: string) {
    return this.memory.keptWhole(sessionId, conversationId);
  }

  public readKept(sessionId: string, read: KeptRead) {
    return this.memory.readKept(sessionId, read);
  }

  public hold<Result>(
    sessionId: string,
    work: () => Promise<Result>,
  ): Promise<Result> {
    return this.memory.hold(sessionId, work);
  }

  public valuesOf(sessionId: string, read: KeptRead) {
    return this.memory.valuesOf(sessionId, read);
  }

  public held(places: ReadonlyMap<string, ConversationPlace>) {
    return this.memory.held(places);
  }

  public lastLines(sessionId: string, read: ConversationEndRead) {
    return this.memory.lastLines(sessionId, read);
  }

  public realPath(path: string): Promise<string | null> {
    return this.memory.realPath(path);
  }
}

describe("SessionConversationService", () => {
  let bed: TaskCreationBed;
  let store: InMemoryConversationStoreAdapter;
  let conversations: SessionConversationService;
  let writer: SessionWriteService;

  async function boot({
    env = {},
    port,
  }: {
    env?: Record<string, string>;
    port?: ConversationStorePort;
  } = {}): Promise<void> {
    store = new InMemoryConversationStoreAdapter();
    const shell = new FakeShellEnvironmentAdapter();
    shell.launchEnv = {
      PATH: FAKE_GIT.slice(0, -"/git".length),
      HOME: "/home/fake",
      ...env,
    };
    bed = await bootTaskCreation({
      overrides: [
        { provide: CONVERSATION_STORE_PORT, useValue: port ?? store },
        { provide: SHELL_ENVIRONMENT_PORT, useValue: shell },
      ],
    });
    conversations = bed.module.get(SessionConversationService);
    writer = bed.module.get(SessionWriteService);
    await bed.module.get(SessionService).create({
      id: SESSION,
      taskId: TASK,
      prompt: "Fix the login",
      model: "opus",
      effort: "high",
      permissionMode: "own",
      fastMode: false,
    });
    await writer.change(SESSION, (session, at) =>
      session.converse(CONVERSATION, at),
    );
  }

  function locate(place: ConversationPlace = PLACE): Promise<void> {
    return writer.run(SESSION, (queued) =>
      conversations.located(queued, {
        taskId: TASK,
        place,
        conversation: conversationsOfAgent(bed.module),
      }),
    );
  }

  it("tells where the conversation of a started session is, and nothing for one never started", async () => {
    await boot();
    await locate();
    await expect(
      conversations.placesOf({ sessionIds: [SESSION] }),
    ).resolves.toEqual([]);
    const startedAt = new Date("2026-12-24T09:00:00.000Z");
    await writer.change(SESSION, (session) => {
      session.start(startedAt);
      return true;
    });

    const places = [
      {
        sessionId: SESSION,
        taskId: TASK,
        agent: "claude",
        stepIndex: null,
        conversationId: CONVERSATION,
        conversationFile: PLACE.file,
        startedAt,
        lastActiveAt: startedAt,
      },
    ];
    await expect(
      conversations.placesOf({ sessionIds: [SESSION, "unknown"] }),
    ).resolves.toEqual(places);
    await expect(
      conversations.placesOf({ conversationIds: [CONVERSATION] }),
    ).resolves.toEqual(places);
  });

  it("lists the started sessions changed since a date, with their conversation", async () => {
    await boot();
    await locate();
    const { updatedAt } = await stored();
    await expect(conversations.changedSince(updatedAt)).resolves.toEqual([]);
    await writer.change(SESSION, (session) => {
      session.start(updatedAt);
      return true;
    });

    await expect(conversations.changedSince(updatedAt)).resolves.toEqual([
      {
        sessionId: SESSION,
        taskId: TASK,
        conversationId: CONVERSATION,
        conversationFile: PLACE.file,
        changedAt: updatedAt,
      },
    ]);
    await expect(
      conversations.changedSince(new Date(updatedAt.getTime() + 1)),
    ).resolves.toEqual([]);
  });

  function keptEvents(): ConversationKeptEvent[] {
    const heard: ConversationKeptEvent[] = [];
    bed.module.get(EventBus).subscribe((event) => {
      if (event instanceof ConversationKeptEvent) {
        heard.push(event);
      }
    });
    return heard;
  }

  async function stored(): Promise<SessionAggregate> {
    const found = await bed.module
      .get<symbol, SessionRepositoryPort>(SESSION_REPOSITORY)
      .getById(SESSION);
    if (found === null) {
      throw new Error("the session is not stored");
    }
    return found;
  }

  afterEach(async () => {
    await bed.module.close();
  });

  describe("where the conversation is", () => {
    it("keeps the file Claude Code reports on the session, and writes it once", async () => {
      await boot();
      await locate();
      const written = (await stored()).updatedAt;
      bed.clock.advance(1000);

      await locate();

      expect((await stored()).conversationFile).toBe(PLACE.file);
      expect((await stored()).updatedAt).toEqual(written);
    });

    it("ignores a file outside the projects of Claude Code's config folder, and says so", async () => {
      await boot();

      await locate({
        conversationId: CONVERSATION,
        file: `/tmp/${CONVERSATION}.jsonl`,
      });

      expect((await stored()).conversationFile).toBeNull();
      expect(bed.logger.messages("warn")).toContain(
        "a conversation file outside the folder of its agent was ignored",
      );
    });

    it("reads the config folder the agent is given, when there is one", async () => {
      await boot({ env: { CLAUDE_CONFIG_DIR: "/config/claude" } });
      const file = `/config/claude/projects/-work/${CONVERSATION}.jsonl`;

      await locate({ conversationId: CONVERSATION, file });
      await locate();

      expect((await stored()).conversationFile).toBe(file);
    });
  });

  it("keeps a conversation told under the real path of a linked config folder", async () => {
    const linked = new InMemoryConversationStoreAdapter();
    linked.realPath = () => Promise.resolve("/volume/claude/projects");
    await boot({ port: linked });
    const file = `/volume/claude/projects/-work/${CONVERSATION}.jsonl`;

    await locate({ conversationId: CONVERSATION, file });
    expect((await stored()).conversationFile).toBe(file);

    await locate();
    expect((await stored()).conversationFile).toBe(PLACE.file);
  });

  describe("when the conversation is copied", () => {
    it("copies at the end of a reply at most every five minutes", async () => {
      await boot();
      store.write(PLACE.file, "{}\n");
      await locate();

      conversations.replied(SESSION);
      await vi.waitFor(() => {
        expect(store.kept).toHaveLength(1);
      });
      bed.clock.advance(FIVE_MINUTES - 1);
      conversations.replied(SESSION);
      await setImmediate();
      expect(store.kept).toHaveLength(1);
      bed.clock.advance(1);
      conversations.replied(SESSION);

      await vi.waitFor(() => {
        expect(store.kept).toHaveLength(2);
      });
    });

    it("copies nothing before Claude Code said where the conversation is", async () => {
      await boot();

      conversations.replied(SESSION);
      conversations.stopped(SESSION);

      await expect(conversations.quit(10)).resolves.toBeUndefined();
      expect(store.kept).toEqual([]);
    });

    it("always copies when the session stops, then forgets where its conversation was", async () => {
      await boot();
      store.write(PLACE.file, "{}\n");
      await locate();
      conversations.replied(SESSION);
      await vi.waitFor(() => {
        expect(store.kept).toHaveLength(1);
      });

      conversations.stopped(SESSION);
      await vi.waitFor(() => {
        expect(store.kept).toHaveLength(2);
      });
      bed.clock.advance(FIVE_MINUTES);
      conversations.replied(SESSION);

      await conversations.quit(10);
      expect(store.kept).toHaveLength(2);
    });

    it("runs one copy of a session at a time, and copies once more for what asked meanwhile", async () => {
      const gated = new GatedStore(new InMemoryConversationStoreAdapter());
      await boot({ port: gated });
      await locate();

      conversations.replied(SESSION);
      conversations.replied(SESSION);
      conversations.stopped(SESSION);
      expect(gated.kept).toHaveLength(1);
      gated.open();
      await vi.waitFor(() => {
        expect(gated.kept).toHaveLength(2);
      });
      gated.open();

      await expect(conversations.quit(1000)).resolves.toBeUndefined();
      expect(gated.kept).toHaveLength(2);
    });

    it("copies every conversation it knows when the app quits, at the clock's instant, and waits no longer than it is told", async () => {
      const gated = new GatedStore(new InMemoryConversationStoreAdapter());
      await boot({ port: gated });
      await locate();

      await conversations.quit(20);

      expect(gated.kept).toEqual([besideClaude(PLACE)]);
      expect(gated.instants).toEqual([bed.clock.now()]);
    });

    it("quits only once the copies are done, when they end in time", async () => {
      const gated = new GatedStore(new InMemoryConversationStoreAdapter());
      await boot({ port: gated });
      await locate();

      const quit = conversations.quit(60_000).then(() => "quit");
      const early = await Promise.race([quit, setImmediate("still copying")]);
      gated.open();

      expect(early).toBe("still copying");
      await expect(quit).resolves.toBe("quit");
    });

    it("says when a copy fails, and keeps going", async () => {
      const failing = new InMemoryConversationStoreAdapter();
      failing.keep = () => Promise.reject(new Error("disk full"));
      await boot({ port: failing });
      await locate();

      conversations.stopped(SESSION);

      await vi.waitFor(() => {
        expect(bed.logger.messages("error")).toContain(
          "the conversation of a session could not be copied",
        );
      });
    });

    it("says why a conversation was not copied", async () => {
      await boot();
      await locate();

      conversations.stopped(SESSION);

      await vi.waitFor(() => {
        expect(bed.logger.messages("warn")).toContain(
          "the conversation of a session was not copied",
        );
      });
    });
  });

  describe("announcing a kept conversation", () => {
    it("announces each copy that changed the kept conversation, with its task, session and file", async () => {
      await boot();
      const heard = keptEvents();
      store.write(PLACE.file, "{}\n");
      await locate();

      conversations.stopped(SESSION);

      await vi.waitFor(() => {
        expect(heard).toEqual([
          new ConversationKeptEvent(TASK, SESSION, CONVERSATION, PLACE.file),
        ]);
      });
    });

    it("announces nothing when the copy found the conversation unchanged", async () => {
      await boot();
      const heard = keptEvents();
      store.write(PLACE.file, "{}\n");
      await locate();
      conversations.replied(SESSION);
      await vi.waitFor(() => {
        expect(heard).toHaveLength(1);
      });

      conversations.stopped(SESSION);
      await vi.waitFor(() => {
        expect(store.kept).toHaveLength(2);
      });

      expect(heard).toHaveLength(1);
    });

    it("announces nothing for the copies of the quit", async () => {
      await boot();
      const heard = keptEvents();
      store.write(PLACE.file, "{}\n");
      await locate();

      await conversations.quit(1000);

      expect(store.kept).toHaveLength(1);
      expect(heard).toEqual([]);
    });

    it("announces only once the copy is kept", async () => {
      await boot();
      const copiesWhenHeard: number[] = [];
      bed.module.get(EventBus).subscribe((event) => {
        if (event instanceof ConversationKeptEvent) {
          copiesWhenHeard.push(store.kept.length);
        }
      });
      store.write(PLACE.file, "{}\n");
      await locate();
      conversations.stopped(SESSION);
      await vi.waitFor(() => {
        expect(copiesWhenHeard).toEqual([1]);
      });

      await expect(conversations.quit(1000)).resolves.toBeUndefined();
    });
  });

  describe("before a resume", () => {
    it("is ready at once when Claude Code never said where the conversation is", async () => {
      await boot();

      await expect(conversations.ready(await stored())).resolves.toBe(true);
      expect(store.putBacks).toEqual([]);
    });

    it("puts a cleared conversation back, and marks it missing when a resume finds no copy until one is put back", async () => {
      await boot();
      store.write(PLACE.file, "{}\n");
      await locate();
      await expect(conversations.ready(await stored())).resolves.toBe(true);
      store.remove(PLACE.file);

      await expect(conversations.ready(await stored())).resolves.toBe(false);
      expect(conversations.isMissing(SESSION)).toBe(false);
      await writer.change(SESSION, (session, at) => {
        session.start(at);
        return true;
      });
      await expect(
        conversations.requireReady(await stored()),
      ).rejects.toBeInstanceOf(SessionConversationNotFoundException);
      expect(conversations.isMissing(SESSION)).toBe(true);
      store.write(PLACE.file, "{}\n");
      conversations.stopped(SESSION);
      await vi.waitFor(() => {
        expect(store.kept).toHaveLength(1);
      });
      store.remove(PLACE.file);

      await expect(conversations.ready(await stored())).resolves.toBe(true);
      expect(conversations.isMissing(SESSION)).toBe(false);
      expect(store.read(PLACE.file)).toBe("{}\n");
    });

    it("waits for the copy under way before it looks for the conversation", async () => {
      const memory = new InMemoryConversationStoreAdapter();
      const gated = new GatedStore(memory);
      await boot({ port: gated });
      memory.write(PLACE.file, "{}\n");
      await locate();
      conversations.stopped(SESSION);

      const ready = conversations.ready(await stored());
      await setImmediate();
      const before = [...memory.putBacks];
      gated.open();

      await expect(ready).resolves.toBe(true);
      expect(before).toEqual([]);
      expect(memory.putBacks).toEqual([SESSION]);
    });

    it("counts a put back that fails as no copy, and says so", async () => {
      const failing = new InMemoryConversationStoreAdapter();
      failing.putBack = () => Promise.reject(new Error("disk full"));
      await boot({ port: failing });
      await locate();

      await expect(conversations.ready(await stored())).resolves.toBe(false);
      expect(bed.logger.messages("error")).toContain(
        "a conversation could not be put back",
      );
    });
  });
});
