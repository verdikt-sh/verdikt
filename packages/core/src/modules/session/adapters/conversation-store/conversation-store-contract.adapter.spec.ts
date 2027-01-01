import { createHash } from "node:crypto";
import {
  lstat,
  mkdir,
  mkdtemp,
  readdir,
  readFile,
  realpath,
  rm,
  symlink,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";

import {
  CONVERSATION_STORE_LIMITS,
  type ConversationStoreLimits,
} from "@repo/core/modules/session/adapters/conversation-store/conversation-store.constants";
import type {
  CarriedFolder,
  ConversationPlace,
  ConversationStorePort,
  LocatedConversation,
  ProvenFile,
} from "@repo/core/modules/session/adapters/conversation-store/conversation-store.port";
import { FileConversationStoreAdapter } from "@repo/core/modules/session/adapters/conversation-store/file-conversation-store.adapter";
import { InMemoryConversationStoreAdapter } from "@repo/core/modules/session/adapters/conversation-store/in-memory-conversation-store.adapter";
import { besideClaude } from "@repo/core/test-utils/agent-testing";
import Database from "better-sqlite3";
import { afterEach, describe, expect, it } from "vitest";

const SESSION = "0190a3c2-7b1e-7c00-9000-000000000001";
const OTHER_SESSION = "0190a3c2-7b1e-7c00-9000-000000000002";
const CONVERSATION = "4b1f6c1e-2c4d-4e5f-8a9b-0c1d2e3f4a5b";
const OTHER_CONVERSATION = "9d2c1b0a-1111-4222-8333-444455556666";
const AT = new Date("2026-11-16T10:00:00.000Z");
const LATER = new Date("2026-11-16T10:05:00.000Z");

interface Store {
  port: ConversationStorePort;
  projects: string;
  write: (path: string, content: string) => Promise<void>;
  writeDatabase: (path: string, values: readonly string[]) => Promise<void>;
  link: (path: string) => Promise<void>;
  remove: (path: string) => Promise<void>;
  read: (path: string) => Promise<string | null>;
  modifiedAt: (path: string) => Promise<number | null>;
  namesIn: (folder: string) => Promise<string[]>;
  forget: (sessionId: string) => Promise<void>;
  close: () => Promise<void>;
}

type OpenStore = (limits?: Partial<ConversationStoreLimits>) => Promise<Store>;

function pause(): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, 20);
  });
}

async function realStore(
  limits: Partial<ConversationStoreLimits> = {},
): Promise<Store> {
  const folder = await realpath(
    await mkdtemp(join(tmpdir(), "verdikt-conversation-store-")),
  );
  const root = join(folder, "conversations");
  await mkdir(root);
  return {
    port: new FileConversationStoreAdapter({
      root,
      limits: { ...CONVERSATION_STORE_LIMITS, ...limits },
    }),
    projects: join(folder, "claude", "projects"),
    write: async (path, content) => {
      await mkdir(dirname(path), { recursive: true });
      await writeFile(path, content);
    },
    writeDatabase: async (path, values) => {
      await mkdir(dirname(path), { recursive: true });
      const database = new Database(path);
      database.exec("CREATE TABLE IF NOT EXISTS item (value TEXT)");
      for (const value of values) {
        database.prepare("INSERT INTO item VALUES (?)").run(value);
      }
      database.close();
    },
    link: async (path) => {
      await mkdir(dirname(path), { recursive: true });
      const target = join(folder, "elsewhere.txt");
      await writeFile(target, "elsewhere");
      await symlink(target, path);
    },
    remove: (path) => rm(path, { recursive: true, force: true }),
    read: async (path) => {
      try {
        return await readFile(path, "utf8");
      } catch {
        return null;
      }
    },
    modifiedAt: async (path) => {
      try {
        return (await lstat(path)).mtimeMs;
      } catch {
        return null;
      }
    },
    namesIn: (path) => readdir(path),
    forget: (sessionId) => rm(join(root, sessionId), { recursive: true }),
    close: () => rm(folder, { recursive: true, force: true }),
  };
}

function memoryStore(
  limits: Partial<ConversationStoreLimits> = {},
): Promise<Store> {
  const port = new InMemoryConversationStoreAdapter({
    ...CONVERSATION_STORE_LIMITS,
    ...limits,
  });
  return Promise.resolve({
    port,
    projects: "/home/fake/.claude/projects",
    write: (path, content) => {
      port.write(path, content);
      return Promise.resolve();
    },
    writeDatabase: (path, values) => {
      port.write(path, `${port.read(path) ?? ""}${values.join("\n")}`);
      return Promise.resolve();
    },
    link: (path) => {
      port.link(path);
      return Promise.resolve();
    },
    remove: (path) => {
      port.remove(path);
      return Promise.resolve();
    },
    read: (path) => Promise.resolve(port.read(path)),
    modifiedAt: (path) => Promise.resolve(port.modifiedAt(path)),
    namesIn: (path) => Promise.resolve(port.namesIn(path)),
    forget: (sessionId) => {
      port.forget(sessionId);
      return Promise.resolve();
    },
    close: () => Promise.resolve(),
  });
}

describe.each<[string, OpenStore]>([
  ["FileConversationStoreAdapter", realStore],
  ["InMemoryConversationStoreAdapter", memoryStore],
])("%s keeps the conversation store port's contract", (_name, open) => {
  let store: Store;
  let place: LocatedConversation;
  let toolResult: string;

  async function openWith(
    limits: Partial<ConversationStoreLimits> = {},
  ): Promise<void> {
    store = await open(limits);
    const folder = join(store.projects, "-work-repo");
    place = besideClaude({
      conversationId: CONVERSATION,
      file: join(folder, `${CONVERSATION}.jsonl`),
    });
    toolResult = join(folder, CONVERSATION, "tool-results", "call-1.txt");
  }

  function besideFolders(): CarriedFolder {
    const agentHome = dirname(store.projects);
    return {
      from: join(agentHome, "sessions", CONVERSATION),
      to: join(agentHome, "other-account", "s", CONVERSATION),
    };
  }

  function elsewhere(): ConversationPlace {
    return {
      conversationId: CONVERSATION,
      file: join(
        dirname(store.projects),
        "other-account",
        "-work-repo",
        `${CONVERSATION}.jsonl`,
      ),
    };
  }

  async function seed(conversation = '{"type":"user"}\n'): Promise<void> {
    await store.write(place.file, conversation);
    await store.write(toolResult, "a tool result");
  }

  async function keptCopy(): Promise<string> {
    await openWith();
    await seed();
    await store.port.keep(SESSION, { place, at: AT });
    return (await store.port.keptWhole(SESSION, CONVERSATION))?.copy ?? "";
  }

  async function lose(): Promise<void> {
    await store.remove(place.file);
    await store.remove(join(dirname(place.file), CONVERSATION));
  }

  afterEach(async () => {
    await store.close();
  });

  it("keeps a copy, and puts the conversation and its tool results back where they were, modified now", async () => {
    await openWith();
    await seed();
    await expect(
      store.port.keep(SESSION, { place: place, at: AT }),
    ).resolves.toBe("kept");
    await lose();
    const before = Date.now() - 1000;

    await expect(store.port.putBack(SESSION, place)).resolves.toBe("put-back");

    await expect(store.read(place.file)).resolves.toBe('{"type":"user"}\n');
    await expect(store.read(toolResult)).resolves.toBe("a tool result");
    expect(await store.modifiedAt(place.file)).toBeGreaterThan(before);
  });

  it("does not copy again a conversation that did not change, and copies it again once it did", async () => {
    await openWith();
    await seed();
    await store.port.keep(SESSION, { place: place, at: AT });

    await expect(
      store.port.keep(SESSION, { place: place, at: AT }),
    ).resolves.toBe("unchanged");
    await store.write(place.file, '{"type":"user"}\n{"type":"assistant"}\n');
    await expect(
      store.port.keep(SESSION, { place: place, at: AT }),
    ).resolves.toBe("kept");
    await lose();
    await store.port.putBack(SESSION, place);
    await expect(store.read(place.file)).resolves.toBe(
      '{"type":"user"}\n{"type":"assistant"}\n',
    );
  });

  it("does not write over its copy when told to only add to it, and the conversation is another one now", async () => {
    await openWith();
    await seed("first\nsecond\n");
    await store.port.keep(SESSION, { place, at: AT });
    const keep = () =>
      store.port.keep(SESSION, { place, at: AT, onlyAdds: true });

    await store.write(place.file, "first\nsecond\nthird\n");
    await expect(keep()).resolves.toBe("kept");
    for (const other of ["third\n", "a longer one, written in its place\n"]) {
      await store.write(place.file, other);
      await expect(keep()).resolves.toBe("replaced");
    }

    await lose();
    await store.port.putBack(SESSION, place);
    await expect(store.read(place.file)).resolves.toBe(
      "first\nsecond\nthird\n",
    );
  });

  it("has nothing to keep when the conversation is not there, and nothing to put back when nothing was kept", async () => {
    await openWith();

    await expect(
      store.port.keep(SESSION, { place: place, at: AT }),
    ).resolves.toBe("absent");
    await expect(store.port.putBack(SESSION, place)).resolves.toBe("no-copy");
  });

  it("refuses a conversation larger than its bound, and keeps the copy it had", async () => {
    await openWith({ conversationBytes: 20 });
    await seed("small\n");
    await store.port.keep(SESSION, { place: place, at: AT });
    await store.write(place.file, "x".repeat(21));

    await expect(
      store.port.keep(SESSION, { place: place, at: AT }),
    ).resolves.toBe("too-large");
    await lose();
    await store.port.putBack(SESSION, place);
    await expect(store.read(place.file)).resolves.toBe("small\n");
  });

  it.each([
    ["more bytes", { besideBytes: 5 }],
    ["more files", { besideFiles: 0 }],
  ])(
    "keeps the conversation alone when its tool results hold %s than their bound",
    async (_case, limits) => {
      await openWith(limits);
      await seed();

      await expect(
        store.port.keep(SESSION, { place: place, at: AT }),
      ).resolves.toBe("kept");
      await lose();
      await expect(store.port.putBack(SESSION, place)).resolves.toBe(
        "put-back",
      );
      await expect(store.read(toolResult)).resolves.toBeNull();
    },
  );

  it("never writes over a conversation that is there", async () => {
    await openWith();
    await seed();
    await store.port.keep(SESSION, { place: place, at: AT });
    await store.write(place.file, "written since\n");

    await expect(store.port.putBack(SESSION, place)).resolves.toBe("present");
    await expect(store.read(place.file)).resolves.toBe("written since\n");
  });

  it("puts back a conversation from another file, modified now, and leaves that file", async () => {
    await openWith();
    const from = join(store.projects, "elsewhere.jsonl");
    await store.write(from, "from the server\n");
    const before = Date.now() - 1000;

    await store.port.putBackFrom({ file: from, beside: [] }, place);

    await expect(store.read(place.file)).resolves.toBe("from the server\n");
    await expect(store.read(from)).resolves.toBe("from the server\n");
    expect(await store.modifiedAt(place.file)).toBeGreaterThan(before);
  });

  it("leaves out of it a last line that did not arrive whole, and puts back nothing without one", async () => {
    await openWith();
    const from = join(store.projects, "elsewhere.jsonl");
    const whole = `${"x".repeat(70_000)}\nsecond\n`;
    await store.write(from, `${whole}{"cut":"${"y".repeat(150_000)}`);

    await store.port.putBackFrom({ file: from, beside: [] }, place);
    await expect(store.read(place.file)).resolves.toBe(whole);

    await lose();
    await store.write(from, '{"cut":');
    await expect(
      store.port.putBackFrom({ file: from, beside: [] }, place),
    ).rejects.toThrow("no whole line");
    await expect(store.read(place.file)).resolves.toBeNull();
  });

  it("never writes another file over a conversation that is there, and fails without that file", async () => {
    await openWith();
    const from = join(store.projects, "elsewhere.jsonl");
    await expect(
      store.port.putBackFrom({ file: from, beside: [] }, place),
    ).rejects.toThrow(from);
    await expect(store.read(place.file)).resolves.toBeNull();
    await store.write(from, "from the server\n");
    await seed("said here\n");

    await store.port.putBackFrom({ file: from, beside: [] }, place);

    await expect(store.read(place.file)).resolves.toBe("said here\n");
  });

  it("puts the tool results back alone when only their folder is gone", async () => {
    await openWith();
    await seed();
    await store.port.keep(SESSION, { place: place, at: AT });
    await store.remove(join(dirname(place.file), CONVERSATION));

    await expect(store.port.putBack(SESSION, place)).resolves.toBe("present");
    await expect(store.read(toolResult)).resolves.toBe("a tool result");
  });

  it("puts nothing back for another conversation than the one it kept", async () => {
    await openWith();
    await seed();
    await store.port.keep(SESSION, { place: place, at: AT });
    await lose();

    await expect(
      store.port.putBack(
        SESSION,
        besideClaude({
          conversationId: OTHER_CONVERSATION,
          file: join(dirname(place.file), `${OTHER_CONVERSATION}.jsonl`),
        }),
      ),
    ).resolves.toBe("no-copy");
  });

  it("lists its copies with their size, and drops those it is asked to", async () => {
    await openWith();
    await expect(store.port.copies()).resolves.toEqual([]);
    await seed();
    await store.port.keep(SESSION, { place, at: AT });
    await store.port.keep(OTHER_SESSION, { place, at: LATER });

    const copies = await store.port.copies();
    expect(
      copies.toSorted((one, other) =>
        one.sessionId.localeCompare(other.sessionId),
      ),
    ).toEqual([
      { sessionId: SESSION, bytes: expect.any(Number), copiedAt: AT },
      { sessionId: OTHER_SESSION, bytes: expect.any(Number), copiedAt: LATER },
    ]);

    await expect(
      store.port.drop([SESSION, "session-not-kept"]),
    ).resolves.toEqual([SESSION]);
    await expect(store.port.copies()).resolves.toMatchObject([
      { sessionId: OTHER_SESSION },
    ]);
    await expect(store.port.putBack(SESSION, place)).resolves.toBe("present");
    await lose();
    await expect(store.port.putBack(SESSION, place)).resolves.toBe("no-copy");
  });

  it("copies regular files only: a linked conversation is not there, and a linked tool result is left out", async () => {
    await openWith();
    await store.link(place.file);

    await expect(
      store.port.keep(SESSION, { place: place, at: AT }),
    ).resolves.toBe("absent");
    await store.remove(place.file);
    await seed();
    await store.link(join(dirname(toolResult), "linked.txt"));
    await store.port.keep(SESSION, { place: place, at: AT });
    await lose();
    await store.port.putBack(SESSION, place);
    await expect(store.read(toolResult)).resolves.toBe("a tool result");
    await expect(
      store.read(join(dirname(toolResult), "linked.txt")),
    ).resolves.toBeNull();
  });

  it("puts nothing back once its copy is gone", async () => {
    await openWith();
    await seed();
    await store.port.keep(SESSION, { place: place, at: AT });
    await store.forget(SESSION);
    await lose();

    await expect(store.port.putBack(SESSION, place)).resolves.toBe("no-copy");
  });

  async function textOf(path: string | null): Promise<string> {
    const kept = await store.port.keptWhole(SESSION, CONVERSATION);
    const pieces: Uint8Array[] = [];
    for await (const piece of store.port.readKept(SESSION, {
      copy: kept?.copy ?? "",
      path,
    })) {
      pieces.push(piece);
    }
    return Buffer.concat(pieces).toString("utf8");
  }

  const brought = (name: string): string =>
    join(store.projects, "downloads", name);

  describe("with the files its agent keeps beside it", () => {
    let subagent: string;
    let session: string;
    let tools: string;

    async function openWithSession(
      limits: Partial<ConversationStoreLimits> = {},
    ): Promise<void> {
      await openWith(limits);
      const folder = dirname(place.file);
      subagent = join(folder, CONVERSATION, "subagents", "agent-a1.jsonl");
      session = join(folder, "sessions", CONVERSATION);
      tools = join(folder, "shared-tools");
      place = {
        ...place,
        beside: [
          ...place.beside,
          {
            name: "session",
            folder: session,
            needed: ["session.sqlite", "meta.json"],
            databases: ["session.sqlite"],
            leftOut: [".lock", "-wal", "-shm", "-journal"],
            mentioned: null,
          },
          {
            name: "tools",
            folder: tools,
            needed: [],
            databases: [],
            leftOut: [],
            mentioned: {
              database: "session/session.sqlite",
              as: /shared-tools\/(?<name>[\w.-]+)/gu,
            },
          },
        ],
      };
      await seed();
      await store.write(subagent, "a subagent\n");
      await store.writeDatabase(join(session, "session.sqlite"), [
        "read /work/shared-tools/mine.txt for the rest",
      ]);
      await store.write(join(session, "meta.json"), "{}");
      await store.write(join(session, "held.lock"), "1");
      await store.write(join(tools, "mine.txt"), "a large output");
      await store.write(join(tools, "theirs.txt"), "of another conversation");
    }

    async function loseAll(): Promise<void> {
      await lose();
      await store.remove(session);
      await store.remove(tools);
    }

    it("keeps them all, leaves out locks and what another conversation wrote, and puts every one back", async () => {
      await openWithSession();
      await store.port.keep(SESSION, { place, at: AT });
      const kept = await store.port.keptWhole(SESSION, CONVERSATION);
      expect(kept?.files.map(({ path }) => path).toSorted()).toEqual([
        "session/meta.json",
        "session/session.sqlite",
        "subagents/agent-a1.jsonl",
        "tool-results/call-1.txt",
        "tools/mine.txt",
      ]);
      expect(kept?.files.filter(({ isDatabase }) => isDatabase)).toMatchObject([
        { path: "session/session.sqlite" },
      ]);
      await loseAll();

      await expect(store.port.putBack(SESSION, place)).resolves.toBe(
        "put-back",
      );

      await expect(store.read(subagent)).resolves.toBe("a subagent\n");
      await expect(store.read(join(tools, "mine.txt"))).resolves.toBe(
        "a large output",
      );
      await expect(
        store.read(join(session, "session.sqlite")),
      ).resolves.toContain("shared-tools/mine.txt");
      await expect(store.namesIn(tools)).resolves.toEqual(["mine.txt"]);
      await expect(store.read(join(session, "held.lock"))).resolves.toBeNull();
    });

    it("gives back the bytes and the hash of each, and those of the conversation", async () => {
      await openWithSession();
      await store.port.keep(SESSION, { place, at: AT });

      const kept = await store.port.keptWhole(SESSION, CONVERSATION);

      expect(kept?.bytes).toBe('{"type":"user"}\n'.length);
      await expect(textOf(null)).resolves.toBe('{"type":"user"}\n');
      await expect(textOf("subagents/agent-a1.jsonl")).resolves.toBe(
        "a subagent\n",
      );
      expect(kept?.files).toContainEqual({
        path: "subagents/agent-a1.jsonl",
        bytes: 11,
        hash: createHash("sha256").update("a subagent\n").digest("hex"),
        isDatabase: false,
        source: expect.objectContaining({ size: 11 }) as unknown,
      });
      const values: string[] = [];
      for await (const value of store.port.valuesOf(SESSION, {
        copy: kept?.copy ?? "",
        path: "session/session.sqlite",
      })) {
        values.push(Buffer.from(value ?? []).toString("utf8"));
      }
      expect(values).toContain("read /work/shared-tools/mine.txt for the rest");
      await expect(
        store.port.keptWhole(SESSION, OTHER_CONVERSATION),
      ).resolves.toBeNull();
    });

    it("copies again when one of them alone changed, and not when nothing did", async () => {
      await openWithSession();
      await store.port.keep(SESSION, { place, at: AT });
      await expect(store.port.keep(SESSION, { place, at: AT })).resolves.toBe(
        "unchanged",
      );
      await store.write(subagent, "a subagent\nthat went on\n");

      await expect(store.port.keep(SESSION, { place, at: AT })).resolves.toBe(
        "kept",
      );

      await expect(textOf("subagents/agent-a1.jsonl")).resolves.toBe(
        "a subagent\nthat went on\n",
      );
      await expect(textOf(null)).resolves.toBe('{"type":"user"}\n');
    });

    it("holds on to one its agent deleted since", async () => {
      await openWithSession();
      await store.port.keep(SESSION, { place, at: AT });
      await store.remove(subagent);
      await store.write(place.file, '{"type":"user"}\n{"type":"user"}\n');
      await store.port.keep(SESSION, { place, at: LATER });
      await loseAll();

      await store.port.putBack(SESSION, place);

      await expect(store.read(subagent)).resolves.toBe("a subagent\n");
    });

    it("never writes over one that is there, and puts back the missing ones beside it", async () => {
      await openWithSession();
      await store.port.keep(SESSION, { place, at: AT });
      await store.remove(place.file);
      await store.remove(toolResult);
      await store.write(subagent, "written since\n");

      await store.port.putBack(SESSION, place);

      await expect(store.read(subagent)).resolves.toBe("written since\n");
      await expect(store.read(toolResult)).resolves.toBe("a tool result");
    });

    it("says which are too large for it, and keeps the others", async () => {
      await openWithSession({ sideFileBytes: 12 });
      await store.port.keep(SESSION, { place, at: AT });

      const kept = await store.port.keptWhole(SESSION, CONVERSATION);

      expect(kept?.leftBehind).toContainEqual({
        path: "tool-results/call-1.txt",
        why: "too-large",
      });
      expect(kept?.files.map(({ path }) => path)).toContain(
        "subagents/agent-a1.jsonl",
      );
    });

    it("never lets go of one only it has, however much its agent wrote since", async () => {
      await openWithSession({ besideFiles: 5 });
      await store.port.keep(SESSION, { place, at: AT });
      await store.remove(subagent);
      await store.write(join(dirname(toolResult), "a-first.txt"), "newer");

      await store.port.keep(SESSION, { place, at: LATER });

      const kept = await store.port.keptWhole(SESSION, CONVERSATION);
      expect(kept?.files.map(({ path }) => path)).toContain(
        "subagents/agent-a1.jsonl",
      );
      expect(kept?.leftBehind).toHaveLength(1);
    });

    it("says that a link among them was not copied", async () => {
      await openWithSession();
      await store.link(join(dirname(toolResult), "linked.txt"));

      await store.port.keep(SESSION, { place, at: AT });

      const kept = await store.port.keptWhole(SESSION, CONVERSATION);
      expect(kept?.leftBehind).toEqual([
        { path: "tool-results/linked.txt", why: "unreadable" },
      ]);
    });

    it("leaves a copy in use readable while a newer one replaces it, and drops none in use", async () => {
      await openWithSession();
      await store.port.keep(SESSION, { place, at: AT });
      const kept = await store.port.keptWhole(SESSION, CONVERSATION);

      await store.port.hold(SESSION, async () => {
        await store.write(subagent, "a subagent\nthat went on\n");
        await store.port.keep(SESSION, { place, at: LATER });
        const pieces: Uint8Array[] = [];
        for await (const piece of store.port.readKept(SESSION, {
          copy: kept?.copy ?? "",
          path: "subagents/agent-a1.jsonl",
        })) {
          pieces.push(piece);
        }
        expect(Buffer.concat(pieces).toString("utf8")).toBe("a subagent\n");
        await expect(store.port.drop([SESSION])).resolves.toEqual([]);
      });

      await expect(store.port.drop([SESSION])).resolves.toEqual([SESSION]);
    });

    it("has no copy to put back without the ones the agent cannot do without", async () => {
      await openWithSession({ sideFileBytes: 2 });
      await store.port.keep(SESSION, { place, at: AT });
      await expect(store.port.isWhole(SESSION, place)).resolves.toBe(true);
      await loseAll();

      await expect(store.port.isWhole(SESSION, place)).resolves.toBe(false);
      await expect(store.port.putBack(SESSION, place)).resolves.toBe("no-copy");
      await expect(store.read(place.file)).resolves.toBeNull();
    });

    async function arrived(): Promise<void> {
      await openWithSession();
      await loseAll();
      await store.write(brought("main"), "from the server\n");
      await store.write(brought("agent"), "its subagent\n");
      await store.write(brought("meta"), "{}");
      await store.writeDatabase(brought("db"), ["what it said"]);
    }

    describe("brought from elsewhere", () => {
      it("puts each at its place, and never outside the folders of its agent", async () => {
        await arrived();

        await expect(
          store.port.putBackFrom(
            {
              file: brought("main"),
              beside: [
                { path: "subagents/agent-a1.jsonl", file: brought("agent") },
                { path: "session/session.sqlite", file: brought("db") },
                { path: "session/meta.json", file: brought("meta") },
                { path: "session/held.lock", file: brought("agent") },
                { path: "elsewhere/agent.jsonl", file: brought("agent") },
                { path: "subagents/../../../a.jsonl", file: brought("agent") },
              ],
            },
            place,
          ),
        ).resolves.toBe("put-back");

        await expect(store.read(place.file)).resolves.toBe("from the server\n");
        await expect(store.read(subagent)).resolves.toBe("its subagent\n");
        await expect(
          store.read(join(session, "session.sqlite")),
        ).resolves.toContain("what it said");
        expect((await store.namesIn(session)).toSorted()).toEqual([
          "meta.json",
          "session.sqlite",
        ]);
        await expect(
          store.read(join(dirname(store.projects), "a.jsonl")),
        ).resolves.toBeNull();
      });

      it("puts nothing back without one its agent cannot do without", async () => {
        await arrived();

        await expect(
          store.port.putBackFrom(
            {
              file: brought("main"),
              beside: [{ path: "session/meta.json", file: brought("meta") }],
            },
            place,
          ),
        ).resolves.toBe("incomplete");

        await expect(store.read(place.file)).resolves.toBeNull();
        await expect(
          store.read(join(session, "meta.json")),
        ).resolves.toBeNull();
      });
    });
  });

  describe("carried to another account", () => {
    const SHORTER = '{"type":"user"}\n';
    const LONGER = '{"type":"user"}\n{"type":"assistant"}\n';

    it("copies the conversation and what is beside it, and leaves the source as it was", async () => {
      await openWith();
      await seed();
      const to = elsewhere();

      await store.port.carry(place, { ...to, folders: [] });

      await expect(store.read(to.file)).resolves.toBe('{"type":"user"}\n');
      await expect(
        store.read(
          join(dirname(to.file), CONVERSATION, "tool-results", "call-1.txt"),
        ),
      ).resolves.toBe("a tool result");
      await expect(store.read(place.file)).resolves.toBe('{"type":"user"}\n');
    });

    it("goes on from the fuller copy when one holds all of the other", async () => {
      await openWith();
      const to = elsewhere();
      await seed(LONGER);
      await store.write(to.file, SHORTER);

      await store.port.carry(place, { ...to, folders: [] });
      await expect(store.read(to.file)).resolves.toBe(LONGER);

      await store.write(place.file, SHORTER);
      await store.port.carry(place, { ...to, folders: [] });
      await expect(store.read(to.file)).resolves.toBe(LONGER);
      await expect(store.namesIn(dirname(to.file))).resolves.toHaveLength(2);
    });

    it("goes on from the last continued when both went on, and sets the other one aside", async () => {
      await openWith();
      const to = elsewhere();
      const there = `${SHORTER}{"type":"assistant","text":"a long reply there"}\n`;
      const here = `${SHORTER}{"type":"assistant"}\n`;
      await store.write(to.file, there);
      await pause();
      await seed(here);

      await store.port.carry(place, { ...to, folders: [] });

      await expect(store.read(to.file)).resolves.toBe(here);
      await expect(store.read(place.file)).resolves.toBe(here);
      const names = await store.namesIn(dirname(to.file));
      const aside = names.filter((name) => name.includes(".aside-"));
      expect(aside).toHaveLength(1);
      expect(aside[0]).not.toMatch(/\.jsonl$/u);
      await expect(
        store.read(join(dirname(to.file), aside[0] ?? "")),
      ).resolves.toBe(there);
    });

    it("keeps the copy there when it was the last continued, and leaves both", async () => {
      await openWith();
      const to = elsewhere();
      const there = `${SHORTER}{"type":"assistant"}\n`;
      const here = `${SHORTER}{"type":"assistant","text":"a long reply here"}\n`;
      await seed(here);
      await pause();
      await store.write(to.file, there);

      await store.port.carry(place, { ...to, folders: [] });

      await expect(store.read(to.file)).resolves.toBe(there);
      await expect(store.read(place.file)).resolves.toBe(here);
    });

    describe("with a folder of the agent beside it", () => {
      it("carries it whole, and leaves the first one where it is", async () => {
        await openWith();
        const { from, to } = besideFolders();
        await seed();
        await store.write(join(from, "state.json"), "here");
        await store.write(join(from, "deep", "usage.json"), "1");

        await store.port.carry(place, {
          ...elsewhere(),
          folders: [{ from, to }],
        });

        await expect(store.read(join(to, "state.json"))).resolves.toBe("here");
        await expect(store.read(join(to, "deep", "usage.json"))).resolves.toBe(
          "1",
        );
        await expect(store.read(join(from, "state.json"))).resolves.toBe(
          "here",
        );
      });

      it("replaces the one a shorter copy left there, with nothing of it left", async () => {
        await openWith();
        const { from, to } = besideFolders();
        await seed(LONGER);
        await store.write(elsewhere().file, SHORTER);
        await store.write(join(from, "state.json"), "here");
        await store.write(join(to, "old.json"), "old");

        await store.port.carry(place, {
          ...elsewhere(),
          folders: [{ from, to }],
        });

        await expect(store.namesIn(to)).resolves.toEqual(["state.json"]);
      });

      it("sets the other one aside with its conversation when both went on", async () => {
        await openWith();
        const { from, to } = besideFolders();
        const elsewhereFile = elsewhere().file;
        await store.write(elsewhereFile, `${SHORTER}{"there":1}\n`);
        await store.write(join(to, "state.json"), "there");
        await pause();
        await seed(`${SHORTER}{"here":1}\n`);
        await store.write(join(from, "state.json"), "here");

        await store.port.carry(place, {
          ...elsewhere(),
          folders: [{ from, to }],
        });

        await expect(store.read(join(to, "state.json"))).resolves.toBe("here");
        const names = await store.namesIn(dirname(elsewhereFile));
        const aside = names.find((name) => name.endsWith(".folders"));
        await expect(
          store.read(
            join(
              dirname(elsewhereFile),
              aside ?? "",
              CONVERSATION,
              "state.json",
            ),
          ),
        ).resolves.toBe("there");
      });

      it("leaves the one there when the copy there is the fuller one", async () => {
        await openWith();
        const { from, to } = besideFolders();
        await seed(SHORTER);
        await store.write(elsewhere().file, LONGER);
        await store.write(join(from, "state.json"), "here");
        await store.write(join(to, "state.json"), "there");

        await store.port.carry(place, {
          ...elsewhere(),
          folders: [{ from, to }],
        });

        await expect(store.read(join(to, "state.json"))).resolves.toBe("there");
      });
    });

    it("carries nothing when the conversation is not there", async () => {
      await openWith();
      const to = elsewhere();

      await store.port.carry(place, { ...to, folders: [] });

      await expect(store.read(to.file)).resolves.toBeNull();
    });
  });

  it("reads the end of a conversation where it is, and says whether that is all of it", async () => {
    await openWith();
    await seed("first\nsecond\nthird\n");

    await expect(store.port.held(new Map([[SESSION, place]]))).resolves.toEqual(
      new Set([SESSION]),
    );
    await expect(
      store.port.lastLines(SESSION, { place, maxBytes: 100 }),
    ).resolves.toEqual({ lines: ["first", "second", "third"], whole: true });
    await expect(
      store.port.lastLines(SESSION, { place, maxBytes: 13 }),
    ).resolves.toEqual({ lines: ["second", "third"], whole: false });
  });

  it("reads the copy it keeps of a conversation that is gone, and puts nothing back", async () => {
    await openWith();
    await seed("first\nsecond\nthird\n");
    await store.port.keep(SESSION, { place, at: AT });
    await lose();

    await expect(store.port.held(new Map([[SESSION, place]]))).resolves.toEqual(
      new Set([SESSION]),
    );
    await expect(
      store.port.lastLines(SESSION, { place, maxBytes: 100 }),
    ).resolves.toEqual({ lines: ["first", "second", "third"], whole: true });
    await expect(
      store.port.lastLines(SESSION, { place, maxBytes: 13 }),
    ).resolves.toEqual({ lines: ["second", "third"], whole: false });
    await expect(store.read(place.file)).resolves.toBeNull();
    await expect(store.read(toolResult)).resolves.toBeNull();
  });

  it("unpacks the copy it keeps somewhere else, over what is there, and says when it keeps none", async () => {
    await openWith();
    await seed("first\nsecond\n");
    await store.port.keep(SESSION, { place, at: AT });
    await lose();
    const to = { ...place, file: join(dirname(place.file), "sent.jsonl") };

    await expect(store.port.unpack(SESSION, to)).resolves.toBe(true);
    await expect(store.port.unpack(SESSION, to)).resolves.toBe(true);
    await expect(store.read(to.file)).resolves.toBe("first\nsecond\n");
    await expect(store.read(place.file)).resolves.toBeNull();
    await expect(
      store.port.unpack(SESSION, { ...to, conversationId: OTHER_CONVERSATION }),
    ).resolves.toBe(false);
  });

  it("holds nothing of a conversation it never kept, nor of another one than it kept", async () => {
    await openWith();
    const read = { place, maxBytes: 100 };

    await expect(store.port.held(new Map([[SESSION, place]]))).resolves.toEqual(
      new Set([]),
    );
    await expect(store.port.lastLines(SESSION, read)).resolves.toBeNull();
    await seed();
    await store.port.keep(SESSION, { place, at: AT });
    await lose();
    const other = {
      conversationId: OTHER_CONVERSATION,
      file: join(dirname(place.file), `${OTHER_CONVERSATION}.jsonl`),
    };
    await expect(store.port.held(new Map([[SESSION, other]]))).resolves.toEqual(
      new Set([]),
    );
    await expect(
      store.port.lastLines(SESSION, { place: other, maxBytes: 100 }),
    ).resolves.toBeNull();
  });

  describe("what leaves", () => {
    const LEAVING = "0190a3c2-7b1e-7c00-9000-0000000000a1";

    it("sets the copy aside and leaves the agent's own files, then puts it back as it was", async () => {
      const copy = await keptCopy();

      await expect(
        store.port.leaving.setAside(SESSION, {
          leavingId: LEAVING,
          copy,
          place: null,
        }),
      ).resolves.toBe("set-aside");
      await expect(
        store.port.keptWhole(SESSION, CONVERSATION),
      ).resolves.toBeNull();
      await expect(store.read(place.file)).resolves.not.toBeNull();

      await store.port.leaving.putBack(LEAVING);
      await expect(
        store.port.keptWhole(SESSION, CONVERSATION),
      ).resolves.toMatchObject({ copy });
    });

    it("takes exactly the files of that conversation with it when asked to, and puts them back", async () => {
      const copy = await keptCopy();
      const neighbour = join(
        dirname(place.file),
        `${OTHER_CONVERSATION}.jsonl`,
      );
      await store.write(neighbour, "of another conversation");

      await store.port.leaving.setAside(SESSION, {
        leavingId: LEAVING,
        copy,
        place,
      });
      await expect(store.read(place.file)).resolves.toBeNull();
      await expect(store.read(toolResult)).resolves.toBeNull();
      await expect(store.read(neighbour)).resolves.toBe(
        "of another conversation",
      );

      await store.port.leaving.putBack(LEAVING);
      await expect(store.read(place.file)).resolves.toBe('{"type":"user"}\n');
      await expect(store.read(toolResult)).resolves.toBe("a tool result");
    });

    it("touches nothing when the copy is not the one that was proven", async () => {
      const copy = await keptCopy();
      await store.write(place.file, '{"type":"user"}\n{"type":"assistant"}\n');
      await store.port.keep(SESSION, { place, at: LATER });

      await expect(
        store.port.leaving.setAside(SESSION, {
          leavingId: LEAVING,
          copy,
          place,
        }),
      ).resolves.toBe("changed");
      await expect(store.read(place.file)).resolves.not.toBeNull();
      await expect(
        store.port.keptWhole(SESSION, CONVERSATION),
      ).resolves.not.toBeNull();
    });

    it("touches nothing when the agent wrote more since", async () => {
      const copy = await keptCopy();
      await store.write(place.file, '{"type":"user"}\n{"type":"assistant"}\n');

      await expect(
        store.port.leaving.setAside(SESSION, {
          leavingId: LEAVING,
          copy,
          place,
        }),
      ).resolves.toBe("changed");
      await expect(store.read(place.file)).resolves.not.toBeNull();
    });

    it("deletes for good only what was set aside, and says nothing when asked twice", async () => {
      const copy = await keptCopy();
      await store.port.leaving.setAside(SESSION, {
        leavingId: LEAVING,
        copy,
        place,
      });

      await store.port.leaving.drop(LEAVING);
      await store.port.leaving.drop(LEAVING);
      await store.port.leaving.putBack(LEAVING);

      await expect(store.read(place.file)).resolves.toBeNull();
      await expect(
        store.port.keptWhole(SESSION, CONVERSATION),
      ).resolves.toBeNull();
    });

    describe("once what it held is proven to be on a server", () => {
      let files: ProvenFile[];

      const proven = () => ({ place, files });

      const fromServer = async () => {
        await store.write(brought("main"), contents.get(place.file) ?? "");
        await store.write(brought("result"), contents.get(toolResult) ?? "");
        return {
          file: brought("main"),
          beside: [
            { path: "tool-results/call-1.txt", file: brought("result") },
          ],
        };
      };

      const contents = new Map<string, string>();

      async function prove(
        prepare: () => Promise<void> = () => Promise.resolve(),
      ): Promise<void> {
        await openWith();
        await seed();
        await prepare();
        await store.port.keep(SESSION, { place, at: AT });
        contents.clear();
        for (const file of [place.file, toolResult]) {
          contents.set(file, (await store.read(file)) ?? "");
        }
        const kept = await store.port.keptWhole(SESSION, CONVERSATION);
        const main = contents.get(place.file) ?? "";
        const hash = createHash("sha256").update(main).digest("hex");
        files = [
          {
            path: null,
            bytes: main.length,
            hash,
            sentHash: hash,
            isDatabase: false,
            source: kept?.source ?? { size: 0, mtimeMs: 0 },
          },
          ...(kept?.files ?? []).map((side) => ({
            ...side,
            sentHash: side.hash,
          })),
        ];
      }

      it("knows it is whole here, even when it went on", async () => {
        await prove();
        await expect(store.port.leaving.holds(proven())).resolves.toBe("all");

        await store.write(
          place.file,
          `${contents.get(place.file) ?? ""}{"type":"assistant"}\n`,
        );
        await expect(store.port.leaving.holds(proven())).resolves.toBe("all");
      });

      it("knows a fragment, and a missing file, from the whole", async () => {
        await prove();
        await store.remove(dirname(toolResult));
        await expect(store.port.leaving.holds(proven())).resolves.toBe("other");

        await store.write(place.file, '{"type":"assistant"}\n');
        await expect(store.port.leaving.holds(proven())).resolves.toBe("other");

        await store.remove(place.file);
        await expect(store.port.leaving.holds(proven())).resolves.toBe(
          "nothing",
        );
      });

      it("puts the proven files back and keeps what stood in their place aside", async () => {
        await prove();
        const download = await fromServer();
        await store.write(place.file, '{"type":"assistant"}\n');
        await store.write(toolResult, "something else");

        await expect(
          store.port.leaving.putProvenBack(download, proven()),
        ).resolves.toEqual({ kind: "put-back", lost: [] });

        await expect(store.read(place.file)).resolves.toBe(
          contents.get(place.file),
        );
        await expect(store.read(toolResult)).resolves.toBe("a tool result");
        const asides = await Promise.all(
          [dirname(place.file), dirname(toolResult)].map(async (folder) =>
            (await store.namesIn(folder))
              .filter((name) => name.includes(".aside-"))
              .map((name) => join(folder, name)),
          ),
        );
        await expect(
          Promise.all(asides.flat().map((file) => store.read(file))),
        ).resolves.toEqual(['{"type":"assistant"}\n', "something else"]);
      });

      describe("with a database beside it", () => {
        const NAME = "session/session.sqlite";
        const SAID = ["what it said", "what it answered", "x".repeat(20_000)];
        let database: string;

        async function withDatabase(): Promise<void> {
          const folder = join(dirname(place.file), "session");
          database = join(folder, "session.sqlite");
          place = {
            ...place,
            beside: [
              ...place.beside,
              {
                name: "session",
                folder,
                needed: ["session.sqlite"],
                databases: ["session.sqlite"],
                leftOut: ["-wal", "-shm"],
                mentioned: null,
              },
            ],
          };
          await store.writeDatabase(database, SAID);
        }

        async function proveWithDatabase(): Promise<void> {
          await prove(withDatabase);
          expect(files.map(({ path }) => path)).toContain(NAME);
        }

        it("does not take a database begun again for the one that was proven", async () => {
          await proveWithDatabase();
          await expect(store.port.leaving.holds(proven())).resolves.toBe("all");

          await store.remove(database);
          await store.writeDatabase(database, []);

          await expect(store.port.leaving.holds(proven())).resolves.toBe(
            "other",
          );
        });

        it("does not take it either once the conversation went on", async () => {
          await proveWithDatabase();
          await store.remove(database);
          await store.writeDatabase(database, []);
          await store.write(
            place.file,
            `${contents.get(place.file) ?? ""}{"type":"assistant"}\n`,
          );

          await expect(store.port.leaving.holds(proven())).resolves.toBe(
            "other",
          );
        });

        it("knows the database that was only written again, or that went on with the conversation", async () => {
          await proveWithDatabase();
          await store.remove(database);
          await store.writeDatabase(database, SAID);
          await expect(store.port.leaving.holds(proven())).resolves.toBe("all");

          await store.writeDatabase(database, ["y".repeat(20_000)]);
          await store.write(
            place.file,
            `${contents.get(place.file) ?? ""}{"type":"assistant"}\n`,
          );
          await expect(store.port.leaving.holds(proven())).resolves.toBe("all");
        });
      });

      it("touches nothing when what came is not what was proven", async () => {
        await prove();
        const download = await fromServer();
        await store.write(brought("result"), "damaged");
        await store.write(place.file, '{"type":"assistant"}\n');
        await store.remove(dirname(toolResult));

        await expect(
          store.port.leaving.putProvenBack(download, proven()),
        ).resolves.toEqual({ kind: "damaged" });
        await expect(store.read(place.file)).resolves.toBe(
          '{"type":"assistant"}\n',
        );
        await expect(store.read(toolResult)).resolves.toBeNull();
      });

      it("names the files that did not come", async () => {
        await prove();
        const { file } = await fromServer();
        await lose();

        await expect(
          store.port.leaving.putProvenBack({ file, beside: [] }, proven()),
        ).resolves.toEqual({
          kind: "put-back",
          lost: ["tool-results/call-1.txt"],
        });
        await expect(store.read(place.file)).resolves.not.toBeNull();
      });
    });
  });
});
