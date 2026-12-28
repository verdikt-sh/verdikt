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
} from "@repo/core/modules/session/adapters/conversation-store/conversation-store.port";
import { FileConversationStoreAdapter } from "@repo/core/modules/session/adapters/conversation-store/file-conversation-store.adapter";
import { InMemoryConversationStoreAdapter } from "@repo/core/modules/session/adapters/conversation-store/in-memory-conversation-store.adapter";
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
  let place: ConversationPlace;
  let toolResult: string;

  async function openWith(
    limits: Partial<ConversationStoreLimits> = {},
  ): Promise<void> {
    store = await open(limits);
    const folder = join(store.projects, "-work-repo");
    place = {
      conversationId: CONVERSATION,
      file: join(folder, `${CONVERSATION}.jsonl`),
    };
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
    ["more bytes", { toolResultsBytes: 5 }],
    ["more files", { toolResultsFiles: 0 }],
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

    await store.port.putBackFrom(from, place);

    await expect(store.read(place.file)).resolves.toBe("from the server\n");
    await expect(store.read(from)).resolves.toBe("from the server\n");
    expect(await store.modifiedAt(place.file)).toBeGreaterThan(before);
  });

  it("leaves out of it a last line that did not arrive whole, and puts back nothing without one", async () => {
    await openWith();
    const from = join(store.projects, "elsewhere.jsonl");
    const whole = `${"x".repeat(70_000)}\nsecond\n`;
    await store.write(from, `${whole}{"cut":"${"y".repeat(150_000)}`);

    await store.port.putBackFrom(from, place);
    await expect(store.read(place.file)).resolves.toBe(whole);

    await lose();
    await store.write(from, '{"cut":');
    await expect(store.port.putBackFrom(from, place)).rejects.toThrow(
      "no whole line",
    );
    await expect(store.read(place.file)).resolves.toBeNull();
  });

  it("never writes another file over a conversation that is there, and fails without that file", async () => {
    await openWith();
    const from = join(store.projects, "elsewhere.jsonl");
    await expect(store.port.putBackFrom(from, place)).rejects.toThrow(from);
    await expect(store.read(place.file)).resolves.toBeNull();
    await store.write(from, "from the server\n");
    await seed("said here\n");

    await store.port.putBackFrom(from, place);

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
      store.port.putBack(SESSION, {
        conversationId: OTHER_CONVERSATION,
        file: join(dirname(place.file), `${OTHER_CONVERSATION}.jsonl`),
      }),
    ).resolves.toBe("no-copy");
  });

  it("lets go of the oldest copies past its bound, never the one it just wrote", async () => {
    await openWith({ storeBytes: 1 });
    await seed();
    await store.port.keep(OTHER_SESSION, { place: place, at: AT });

    await expect(
      store.port.keep(SESSION, { place: place, at: LATER }),
    ).resolves.toBe("kept");
    await lose();
    await expect(store.port.putBack(OTHER_SESSION, place)).resolves.toBe(
      "no-copy",
    );
    await expect(store.port.putBack(SESSION, place)).resolves.toBe("put-back");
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
});
