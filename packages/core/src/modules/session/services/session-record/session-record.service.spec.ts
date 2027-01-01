import {
  CONVERSATION_STORE_PORT,
  type ConversationPlace,
} from "@repo/core/modules/session/adapters/conversation-store/conversation-store.port";
import { InMemoryConversationStoreAdapter } from "@repo/core/modules/session/adapters/conversation-store/in-memory-conversation-store.adapter";
import { CreateSessionCommand } from "@repo/core/modules/session/commands/create-session/create-session.command";
import {
  SESSION_REPOSITORY,
  type SessionRepositoryPort,
} from "@repo/core/modules/session/database/session/session.repository.port";
import { SessionService } from "@repo/core/modules/session/session.service";
import { besideClaude } from "@repo/core/test-utils/agent-testing";
import { archiveSession } from "@repo/core/test-utils/archive-testing";
import {
  bootTaskCreation,
  type TaskCreationBed,
} from "@repo/core/test-utils/task-creation-testing";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

const TASK = "0190a3c2-7b1e-7c00-8000-000000000001";
const SESSION = "0190a3c2-7b1e-7c00-9000-000000000001";
const NEVER_STARTED = "0190a3c2-7b1e-7c00-9000-000000000002";
const FILE = "/home/fake/.claude/projects/-work/conversation.jsonl";
const CONVERSATION = [
  { type: "user", message: { content: "Rename the export button" } },
  {
    type: "assistant",
    message: { content: [{ type: "text", text: "Renamed." }] },
  },
]
  .map((line) => `${JSON.stringify(line)}\n`)
  .join("");

describe("the record of the sessions of a task", () => {
  let bed: TaskCreationBed;
  let store: InMemoryConversationStoreAdapter;
  let place: ConversationPlace;

  async function create(id: string): Promise<void> {
    await bed.commands.execute(
      new CreateSessionCommand({
        id,
        taskId: TASK,
        prompt: "Rename the export button",
        agent: null,
        model: "opus",
        effort: "high",
        permissionMode: "own",
        fastMode: false,
      }),
    );
  }

  beforeEach(async () => {
    bed = await bootTaskCreation();
    store = bed.module.get(CONVERSATION_STORE_PORT);
    await create(SESSION);
    const sessions = bed.module.get<symbol, SessionRepositoryPort>(
      SESSION_REPOSITORY,
    );
    const session = await sessions.getById(SESSION);
    if (session === null) throw new Error("no session");
    session.locate(FILE, bed.clock.now());
    await sessions.save(session);
    place = { conversationId: session.conversationId, file: FILE };
    store.write(FILE, CONVERSATION);
  });

  afterEach(async () => {
    await bed.module.close();
  });

  function read(sessionId: string) {
    return bed.module.get(SessionService).conversationOf(sessionId);
  }

  it("gives what was said in the conversation of an archived session", async () => {
    await archiveSession(bed.module, { sessionId: SESSION, at: new Date() });

    await expect(read(SESSION)).resolves.toEqual({
      messages: [
        { from: "user", text: "Rename the export button" },
        { from: "assistant", text: "Renamed." },
      ],
      whole: true,
    });
  });

  it("reads the copy once Claude Code cleared the conversation, and puts nothing back", async () => {
    await store.keep(SESSION, {
      place: besideClaude(place),
      at: bed.clock.now(),
    });
    store.remove(FILE);

    await expect(read(SESSION)).resolves.toMatchObject({ whole: true });
    expect(store.read(FILE)).toBeNull();
    expect(store.putBacks).toEqual([]);
  });

  it("gives nothing once neither the conversation nor a copy is left", async () => {
    store.remove(FILE);

    await expect(read(SESSION)).resolves.toBeNull();
  });

  it("lists every session of a task, archived ones too, and says which have a conversation", async () => {
    await create(NEVER_STARTED);
    await archiveSession(bed.module, { sessionId: SESSION, at: new Date() });

    const records = await bed.module.get(SessionService).recordsOf(TASK);

    expect(
      records.map(({ id, hasConversation }) => ({ id, hasConversation })),
    ).toEqual(
      expect.arrayContaining([
        { id: SESSION, hasConversation: true },
        { id: NEVER_STARTED, hasConversation: false },
      ]),
    );
    expect(records).toHaveLength(2);
  });
});
