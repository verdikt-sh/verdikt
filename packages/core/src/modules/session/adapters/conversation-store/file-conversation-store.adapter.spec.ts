import {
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
import { gzipSync } from "node:zlib";

import { CONVERSATION_STORE_LIMITS } from "@repo/core/modules/session/adapters/conversation-store/conversation-store.constants";
import type { ConversationPlace } from "@repo/core/modules/session/adapters/conversation-store/conversation-store.port";
import { FileConversationStoreAdapter } from "@repo/core/modules/session/adapters/conversation-store/file-conversation-store.adapter";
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
  let place: ConversationPlace;

  async function sessionsKept(): Promise<string[]> {
    return (await readdir(root)).toSorted();
  }

  beforeEach(async () => {
    folder = await realpath(
      await mkdtemp(join(tmpdir(), "verdikt-conversation-file-")),
    );
    root = join(folder, "conversations");
    await mkdir(root);
    store = new FileConversationStoreAdapter({ root });
    place = {
      conversationId: CONVERSATION,
      file: join(folder, "projects", "-work", `${CONVERSATION}.jsonl`),
    };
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
      version: 1,
      conversationId: CONVERSATION,
      file: place.file,
      copy: expect.stringMatching(/^[\w-]+$/u),
      copiedAt: "2026-11-16T10:00:00.000Z",
      source: { size: 16, mtimeMs: expect.any(Number) },
      bytes: expect.any(Number),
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

  it("never lets go of a copy while it is being put back", async () => {
    const bounded = new FileConversationStoreAdapter({
      root,
      limits: { ...CONVERSATION_STORE_LIMITS, storeBytes: 1 },
    });
    const toolResults = join(dirname(place.file), CONVERSATION, "tool-results");
    const results = Array.from({ length: 200 }, (_, index) =>
      join(toolResults, `call-${String(index)}.txt`),
    );
    for (const result of results) {
      await write(result, "a tool result");
    }
    await bounded.keep(OTHER_SESSION, { place: place, at: AT });
    await rm(dirname(place.file), { recursive: true });
    const other: ConversationPlace = {
      conversationId: OTHER_CONVERSATION,
      file: join(folder, "projects", "-other", `${OTHER_CONVERSATION}.jsonl`),
    };
    await write(other.file, '{"type":"user"}\n');

    const back = bounded.putBack(OTHER_SESSION, place);
    await bounded.keep(SESSION, { place: other, at: LATER });

    await expect(back).resolves.toBe("put-back");
    for (const result of results) {
      await expect(readFile(result, "utf8")).resolves.toBe("a tool result");
    }
  });

  it("gives the real path of a folder, and none for a folder that is not there", async () => {
    await mkdir(join(folder, "real"));
    await symlink(join(folder, "real"), join(folder, "linked"));

    await expect(store.realPath(join(folder, "linked"))).resolves.toBe(
      join(folder, "real"),
    );
    await expect(store.realPath(join(folder, "missing"))).resolves.toBeNull();
  });

  describe("bounded to two copies", () => {
    const CONTENT = '{"type":"user"}\n';
    const COPY_BYTES = gzipSync(CONTENT).length;
    const OLD = "session-old";
    const MIDDLE = "session-middle";
    const NEW = "session-new";
    const NEWEST = "session-newest";

    function boundedStore(): FileConversationStoreAdapter {
      return new FileConversationStoreAdapter({
        root,
        limits: { ...CONVERSATION_STORE_LIMITS, storeBytes: 2 * COPY_BYTES },
      });
    }

    async function keepAt(
      kept: FileConversationStoreAdapter,
      { sessionId, minute }: { sessionId: string; minute: number },
    ): Promise<void> {
      const file = join(folder, "projects", sessionId, `${CONVERSATION}.jsonl`);
      await write(file, CONTENT);
      await expect(
        kept.keep(sessionId, {
          place: { conversationId: CONVERSATION, file },
          at: new Date(AT.getTime() + minute * 60_000),
        }),
      ).resolves.toBe("kept");
    }

    it("lets go of the oldest copy by its date, whatever the order they were made in, and of no more than it must", async () => {
      const bounded = boundedStore();
      await keepAt(bounded, { sessionId: MIDDLE, minute: 2 });
      await keepAt(bounded, { sessionId: OLD, minute: 1 });
      expect(await sessionsKept()).toEqual([MIDDLE, OLD]);

      await keepAt(bounded, { sessionId: NEW, minute: 3 });
      expect(await sessionsKept()).toEqual([MIDDLE, NEW]);

      await keepAt(bounded, { sessionId: NEWEST, minute: 4 });
      expect(await sessionsKept()).toEqual([NEW, NEWEST]);
    });

    it("counts a session copied again once, and as recent as its last copy", async () => {
      const bounded = boundedStore();
      await keepAt(bounded, { sessionId: OLD, minute: 1 });
      await keepAt(bounded, { sessionId: MIDDLE, minute: 2 });
      await keepAt(bounded, { sessionId: OLD, minute: 3 });
      expect(await sessionsKept()).toEqual([MIDDLE, OLD]);

      await keepAt(bounded, { sessionId: NEW, minute: 4 });

      expect(await sessionsKept()).toEqual([NEW, OLD]);
    });

    it("counts the copies an earlier run of the app left", async () => {
      await keepAt(boundedStore(), { sessionId: OLD, minute: 1 });
      await keepAt(boundedStore(), { sessionId: MIDDLE, minute: 2 });

      await keepAt(boundedStore(), { sessionId: NEW, minute: 3 });

      expect(await sessionsKept()).toEqual([MIDDLE, NEW]);
    });

    it("counts the copies another process adds to the same folder while it runs", async () => {
      const bounded = boundedStore();
      await keepAt(bounded, { sessionId: OLD, minute: 1 });
      await keepAt(boundedStore(), { sessionId: MIDDLE, minute: 2 });

      await keepAt(bounded, { sessionId: NEW, minute: 3 });

      expect(await sessionsKept()).toEqual([MIDDLE, NEW]);
    });

    it("lets go of no copy for one that was removed from the disk behind its back", async () => {
      const bounded = boundedStore();
      await keepAt(bounded, { sessionId: OLD, minute: 1 });
      await keepAt(bounded, { sessionId: MIDDLE, minute: 2 });
      await rm(join(root, MIDDLE), { recursive: true });

      await keepAt(bounded, { sessionId: NEW, minute: 3 });

      expect(await sessionsKept()).toEqual([NEW, OLD]);
    });

    it("goes by the manifests of the disk before it lets go of a copy, when another process changed one", async () => {
      const bounded = boundedStore();
      await keepAt(bounded, { sessionId: OLD, minute: 1 });
      await keepAt(bounded, { sessionId: MIDDLE, minute: 2 });
      await keepAt(boundedStore(), { sessionId: OLD, minute: 3 });

      await keepAt(bounded, { sessionId: NEW, minute: 4 });

      expect(await sessionsKept()).toEqual([NEW, OLD]);
    });

    it("neither counts nor removes a session whose manifest became unreadable, and counts it again once it is sound", async () => {
      const bounded = boundedStore();
      await keepAt(bounded, { sessionId: OLD, minute: 1 });
      await keepAt(bounded, { sessionId: MIDDLE, minute: 2 });
      const manifest = join(root, OLD, "manifest.json");
      const sound = await readFile(manifest, "utf8");
      await writeFile(manifest, "{ not json");

      await keepAt(bounded, { sessionId: NEW, minute: 3 });
      expect(await sessionsKept()).toEqual([MIDDLE, NEW, OLD]);

      await writeFile(manifest, sound);
      await keepAt(bounded, { sessionId: NEWEST, minute: 4 });
      expect(await sessionsKept()).toEqual([NEW, NEWEST]);
    });

    it("keeps every copy asked for at once, down to its bound", async () => {
      const bounded = boundedStore();

      await Promise.all([
        keepAt(bounded, { sessionId: OLD, minute: 1 }),
        keepAt(bounded, { sessionId: MIDDLE, minute: 2 }),
        keepAt(bounded, { sessionId: NEW, minute: 3 }),
      ]);

      const kept = await sessionsKept();
      expect(kept).toHaveLength(2);
      for (const sessionId of kept) {
        expect(await readdir(join(root, sessionId))).toHaveLength(2);
      }
    });
  });

  it("reads the manifest of another session once, not at each copy", async () => {
    const manifest = join(root, OTHER_SESSION, "manifest.json");
    await store.keep(OTHER_SESSION, { place, at: AT });
    const restarted = new FileConversationStoreAdapter({ root });
    vi.mocked(readFile).mockClear();

    for (const line of ["1", "2", "3"]) {
      await write(place.file, `${line}\n`);
      await restarted.keep(SESSION, { place, at: LATER });
    }

    expect(
      vi.mocked(readFile).mock.calls.filter(([path]) => path === manifest),
    ).toHaveLength(1);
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
    const other: ConversationPlace = {
      conversationId: OTHER_CONVERSATION,
      file: join(folder, "projects", "-other", `${OTHER_CONVERSATION}.jsonl`),
    };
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
});
