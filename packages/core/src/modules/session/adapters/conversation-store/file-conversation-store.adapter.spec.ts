import {
  chmod,
  mkdir,
  mkdtemp,
  readdir,
  readFile,
  realpath,
  rm,
  stat,
  symlink,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";

import type { LocatedConversation } from "@repo/core/modules/session/adapters/conversation-store/conversation-store.port";
import { FileConversationStoreAdapter } from "@repo/core/modules/session/adapters/conversation-store/file-conversation-store.adapter";
import { besideClaude } from "@repo/core/test-utils/agent-testing";
import Database from "better-sqlite3";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("node:fs/promises", async (original) => {
  const real = await original<typeof import("node:fs/promises")>();
  return { ...real, readFile: vi.fn(real.readFile) };
});

const SESSION = "0190a3c2-7b1e-7c00-9000-000000000001";
const OTHER_SESSION = "0190a3c2-7b1e-7c00-9000-000000000002";
const CONVERSATION = "4b1f6c1e-2c4d-4e5f-8a9b-0c1d2e3f4a5b";
const OTHER_CONVERSATION = "9d2c1b0a-1111-4222-8333-444455556666";
const AT = new Date("2026-11-16T10:00:00.000Z");
const LATER = new Date("2026-11-16T10:05:00.000Z");

async function write(path: string, content: string): Promise<void> {
  await mkdir(dirname(path), { recursive: true });
  await writeFile(path, content);
}

describe("FileConversationStoreAdapter", () => {
  let folder: string;
  let root: string;
  let store: FileConversationStoreAdapter;
  let place: LocatedConversation;

  beforeEach(async () => {
    folder = await realpath(
      await mkdtemp(join(tmpdir(), "verdikt-conversation-file-")),
    );
    root = join(folder, "conversations");
    await mkdir(root);
    store = new FileConversationStoreAdapter({ root });
    place = besideClaude({
      conversationId: CONVERSATION,
      file: join(folder, "projects", "-work", `${CONVERSATION}.jsonl`),
    });
    await write(place.file, '{"type":"user"}\n');
  });

  afterEach(async () => {
    await rm(folder, { recursive: true, force: true });
  });

  it("keeps a compressed copy under the session's folder, beside a manifest that names it and the instant it was given", async () => {
    await store.keep(SESSION, { place: place, at: AT });

    const manifest: unknown = JSON.parse(
      await readFile(join(root, SESSION, "manifest.json"), "utf8"),
    );
    expect(manifest).toEqual({
      version: 2,
      conversationId: CONVERSATION,
      file: place.file,
      copy: expect.stringMatching(/^[\w-]+$/u),
      copiedAt: "2026-11-16T10:00:00.000Z",
      source: { size: 16, mtimeMs: expect.any(Number) },
      bytes: expect.any(Number),
      beside: {
        conversation: { bytes: 16 },
        files: [],
        folders: Object.fromEntries(
          place.beside.map(({ name, folder: from }) => [name, from]),
        ),
        mentioned: [],
        leftBehind: [],
      },
    });
    expect(
      await readdir(join(root, SESSION, (manifest as { copy: string }).copy)),
    ).toEqual(["conversation.jsonl.gz"]);
  });

  it("reads an unreadable manifest as no copy, and writes a sound one at the next copy", async () => {
    await write(join(root, SESSION, "manifest.json"), "{ not json");
    await rm(place.file);

    await expect(store.putBack(SESSION, place)).resolves.toBe("no-copy");
    await write(place.file, '{"type":"user"}\n');
    await expect(store.keep(SESSION, { place: place, at: AT })).resolves.toBe(
      "kept",
    );
    await rm(place.file);
    await expect(store.putBack(SESSION, place)).resolves.toBe("put-back");
  });

  it("clears what an interrupted copy left behind, and the copy it replaced", async () => {
    await store.keep(SESSION, { place: place, at: AT });
    await write(
      join(root, SESSION, "left-behind", "conversation.jsonl.gz"),
      "",
    );
    await write(place.file, '{"type":"user"}\n{"type":"assistant"}\n');

    await store.keep(SESSION, { place: place, at: AT });

    const names = await readdir(join(root, SESSION));
    expect(names).toHaveLength(2);
    expect(names).toContain("manifest.json");
    expect(names).not.toContain("left-behind");
  });

  it("puts a conversation back readable by the user alone", async () => {
    await write(
      join(dirname(place.file), CONVERSATION, "tool-results", "a.txt"),
      "a",
    );
    await store.keep(SESSION, { place: place, at: AT });
    await rm(dirname(place.file), { recursive: true });

    await store.putBack(SESSION, place);

    expect((await stat(place.file)).mode & 0o777).toBe(0o600);
    expect(
      (
        await stat(
          join(dirname(place.file), CONVERSATION, "tool-results", "a.txt"),
        )
      ).mode & 0o777,
    ).toBe(0o600);
    expect(await readdir(dirname(place.file))).toEqual([
      CONVERSATION,
      `${CONVERSATION}.jsonl`,
    ]);
  });

  it("gives the real path of a folder, and none for a folder that is not there", async () => {
    await mkdir(join(folder, "real"));
    await symlink(join(folder, "real"), join(folder, "linked"));

    await expect(store.realPath(join(folder, "linked"))).resolves.toBe(
      join(folder, "real"),
    );
    await expect(store.realPath(join(folder, "missing"))).resolves.toBeNull();
  });

  it("keeps the copy it had when a new one fails before its manifest is switched, and nothing of the new one", async () => {
    await store.keep(SESSION, { place, at: AT });
    const before = (await readdir(join(root, SESSION))).toSorted();
    const blocked = join(
      root,
      SESSION,
      `manifest.json.${String(process.pid)}.tmp`,
    );
    await mkdir(blocked);
    await write(place.file, '{"type":"user"}\n{"type":"assistant"}\n');

    await expect(store.keep(SESSION, { place, at: LATER })).rejects.toThrow(
      "EISDIR",
    );

    await rm(blocked, { recursive: true });
    expect((await readdir(join(root, SESSION))).toSorted()).toEqual(before);
    await rm(place.file);
    await expect(store.putBack(SESSION, place)).resolves.toBe("put-back");
    await expect(readFile(place.file, "utf8")).resolves.toBe(
      '{"type":"user"}\n',
    );
    await store.keep(OTHER_SESSION, { place, at: LATER });
    expect(await readdir(root)).toHaveLength(2);
  });

  it.each([
    ["while it wrote the new copy", "half-written/conversation.jsonl.gz"],
    ["while it wrote the new manifest", "manifest.json.1.tmp"],
  ])(
    "puts the last whole copy back when the process died %s",
    async (_, leftover) => {
      await store.keep(SESSION, { place, at: AT });
      await write(join(root, SESSION, leftover), "cut sho");
      await rm(place.file);
      const restarted = new FileConversationStoreAdapter({ root });

      await expect(restarted.putBack(SESSION, place)).resolves.toBe("put-back");

      await expect(readFile(place.file, "utf8")).resolves.toBe(
        '{"type":"user"}\n',
      );
    },
  );

  it("never mixes two copies of one session asked for at once: the last one is there whole", async () => {
    const other = besideClaude({
      conversationId: OTHER_CONVERSATION,
      file: join(folder, "projects", "-other", `${OTHER_CONVERSATION}.jsonl`),
    });
    await write(
      join(dirname(place.file), CONVERSATION, "tool-results", "first.txt"),
      "first",
    );
    await write(other.file, '{"type":"other"}\n');
    await write(
      join(
        dirname(other.file),
        OTHER_CONVERSATION,
        "tool-results",
        "second.txt",
      ),
      "second",
    );

    await Promise.all([
      store.keep(SESSION, { place, at: AT }),
      store.keep(SESSION, { place: other, at: LATER }),
    ]);
    await rm(join(folder, "projects"), { recursive: true });

    expect(await readdir(join(root, SESSION))).toHaveLength(2);
    await expect(store.putBack(SESSION, place)).resolves.toBe("no-copy");
    await expect(store.putBack(SESSION, other)).resolves.toBe("put-back");
    await expect(readFile(other.file, "utf8")).resolves.toBe(
      '{"type":"other"}\n',
    );
    expect(
      await readdir(
        join(dirname(other.file), OTHER_CONVERSATION, "tool-results"),
      ),
    ).toEqual(["second.txt"]);
  });

  describe("with a database beside the conversation", () => {
    let session: string;
    let database: string;

    beforeEach(() => {
      session = join(folder, "sessions", CONVERSATION);
      database = join(session, "session.sqlite");
      place = {
        ...place,
        beside: [
          {
            name: "session",
            folder: session,
            needed: ["session.sqlite"],
            databases: ["session.sqlite"],
            leftOut: ["-wal", "-shm", "-journal"],
            mentioned: null,
          },
        ],
      };
    });

    async function live(value: string): Promise<Database.Database> {
      await mkdir(session, { recursive: true });
      const open = new Database(database);
      open.pragma("journal_mode = WAL");
      open.pragma("wal_autocheckpoint = 0");
      open.exec("CREATE TABLE IF NOT EXISTS item (value TEXT)");
      open.prepare("INSERT INTO item VALUES (?)").run(value);
      return open;
    }

    function said(): unknown[] {
      const read = new Database(database, { readonly: true });
      try {
        expect(read.pragma("integrity_check", { simple: true })).toBe("ok");
        return read.prepare("SELECT value FROM item").pluck().all();
      } finally {
        read.close();
      }
    }

    it("copies the one it put back as the same file", async () => {
      (await live("first")).close();
      const kept = async () => {
        await store.keep(SESSION, { place, at: AT });
        const whole = await store.keptWhole(SESSION, CONVERSATION);
        return whole?.files.map(({ path, bytes, hash }) => [path, bytes, hash]);
      };
      const before = await kept();
      await rm(session, { recursive: true });
      await rm(place.file);
      await store.putBack(SESSION, place);

      await expect(kept()).resolves.toEqual(before);
    });

    it("keeps what a running agent wrote in it and did not move out of its log yet, and leaves that agent alone", async () => {
      const open = await live("first");
      const log = (await stat(`${database}-wal`)).size;

      await store.keep(SESSION, { place, at: AT });

      expect((await stat(`${database}-wal`)).size).toBe(log);
      open.prepare("INSERT INTO item VALUES (?)").run("since");
      open.close();
      await rm(session, { recursive: true });
      await rm(place.file);
      await store.putBack(SESSION, place);
      expect(said()).toEqual(["first"]);
      expect(await readdir(session)).toContain("session.sqlite");
    });

    it("copies a database at rest without writing anything beside it", async () => {
      (await live("first")).close();

      await store.keep(SESSION, { place, at: AT });

      expect(await readdir(session)).toEqual(["session.sqlite"]);
    });

    it("puts aside a log left by the database that is gone, which would undo the one put back", async () => {
      (await live("first")).close();
      await store.keep(SESSION, { place, at: AT });
      await rm(database);
      await rm(place.file);
      await write(`${database}-wal`, "a stale log");

      await store.putBack(SESSION, place);

      expect(said()).toEqual(["first"]);
      const names = await readdir(session);
      expect(names.filter((name) => name.includes("-wal.aside-"))).toHaveLength(
        1,
      );
    });

    it("says a folder it cannot read", async () => {
      const sealed = dirname(database);
      (await live("first")).close();
      await chmod(sealed, 0o000);
      try {
        await store.keep(SESSION, { place, at: AT });
      } finally {
        await chmod(sealed, 0o700);
      }

      const kept = await store.keptWhole(SESSION, CONVERSATION);
      expect(kept?.leftBehind).toEqual([
        { path: "session", why: "unreadable" },
      ]);
    });

    it("says one it cannot read, and keeps the copy it had of it", async () => {
      (await live("first")).close();
      await store.keep(SESSION, { place, at: AT });
      await write(database, "no longer a database, and longer than its header");

      await store.keep(SESSION, { place, at: LATER });

      const kept = await store.keptWhole(SESSION, CONVERSATION);
      expect(kept?.leftBehind).toEqual([
        { path: "session/session.sqlite", why: "unreadable" },
      ]);
      expect(kept?.files.map(({ path }) => path)).toEqual([
        "session/session.sqlite",
      ]);
    });
  });

  async function madeBefore(): Promise<void> {
    await write(
      join(dirname(place.file), CONVERSATION, "tool-results", "a.txt"),
      "a tool result",
    );
    await store.keep(SESSION, { place, at: AT });
    const manifest = join(root, SESSION, "manifest.json");
    const { beside, ...before } = JSON.parse(
      await readFile(manifest, "utf8"),
    ) as { beside: unknown };
    expect(beside).toBeDefined();
    await writeFile(manifest, JSON.stringify({ ...before, version: 1 }));
    await rm(join(dirname(place.file), CONVERSATION), { recursive: true });
  }

  it("reads the files of a copy an earlier build wrote under the first version", async () => {
    await write(
      join(dirname(place.file), CONVERSATION, "tool-results", "a.txt"),
      "a tool result",
    );
    await store.keep(SESSION, { place, at: AT });
    const kept = await store.keptWhole(SESSION, CONVERSATION);
    const manifest = join(root, SESSION, "manifest.json");
    const text = await readFile(manifest, "utf8");
    await writeFile(manifest, text.replace('"version":2', '"version":1'));

    await expect(store.keptWhole(SESSION, CONVERSATION)).resolves.toEqual(kept);
  });

  describe("over a copy made before it kept every file", () => {
    it("puts its tool results back", async () => {
      await madeBefore();
      await rm(place.file);

      await expect(store.putBack(SESSION, place)).resolves.toBe("put-back");

      await expect(
        readFile(
          join(dirname(place.file), CONVERSATION, "tool-results", "a.txt"),
          "utf8",
        ),
      ).resolves.toBe("a tool result");
    });

    it("says what it holds of one whose conversation is gone", async () => {
      await madeBefore();
      await rm(place.file);

      await expect(store.keep(SESSION, { place, at: LATER })).resolves.toBe(
        "absent",
      );

      await expect(
        store.keptWhole(SESSION, CONVERSATION),
      ).resolves.toMatchObject({
        files: [{ path: "tool-results/a.txt", bytes: 13 }],
      });
    });

    it("carries them into the next copy, which knows their hash", async () => {
      await madeBefore();

      await expect(store.keep(SESSION, { place, at: LATER })).resolves.toBe(
        "kept",
      );

      await expect(
        store.keptWhole(SESSION, CONVERSATION),
      ).resolves.toMatchObject({
        files: [{ path: "tool-results/a.txt", bytes: 13 }],
      });
      await expect(store.keep(SESSION, { place, at: LATER })).resolves.toBe(
        "unchanged",
      );
    });
  });
});
