import { mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { CoreConversationDownloadModule } from "@repo/core/modules/conversation-download/conversation-download.module";
import { ConversationDownloadService } from "@repo/core/modules/conversation-download/conversation-download.service";
import { DeviceStorageService } from "@repo/core/modules/device-storage/device-storage.service";
import type { SessionKey } from "@repo/core/modules/server/adapters/server-api/server-api.port";
import { ServerService } from "@repo/core/modules/server/server.service";
import type { BroughtConversation } from "@repo/core/modules/session/adapters/conversation-store/conversation-store.port";
import { ConversationKeptEvent } from "@repo/core/modules/session/domain/session/conversation-kept.event";
import { SessionService } from "@repo/core/modules/session/session.service";
import { SyncService } from "@repo/core/modules/sync/sync.service";
import {
  bootUploads,
  bytesOf,
  MIB,
  UPLOAD_FILE,
  UPLOAD_TASK,
  type UploadBed,
  writeUploadScript,
} from "@repo/core/test-utils/conversation-upload-testing";
import {
  deviceKindOf,
  removeFrom,
  turnOffTask,
} from "@repo/core/test-utils/device-storage-testing";
import { ruleSending } from "@repo/core/test-utils/sending-testing";
import { CONNECTED_ORGANISATION_ID } from "@repo/core/test-utils/server-testing";
import { firstSessionIdOf } from "@repo/core/test-utils/task-creation-testing";
import {
  CONVERSATION_READING_FEATURE,
  CONVERSATIONS_FEATURE,
} from "@repo/server-contract/protocol";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const SESSION = firstSessionIdOf(UPLOAD_TASK);
const OF = { taskId: UPLOAD_TASK, sessionId: SESSION };
const BOTH = {
  features: [CONVERSATIONS_FEATURE, CONVERSATION_READING_FEATURE],
};
const SAID = `${JSON.stringify({
  type: "assistant",
  message: { content: "Done." },
})}\n`;

type ReadChunk = UploadBed["api"]["conversationCopies"]["readChunk"];
type Answer = Awaited<ReturnType<ReadChunk>>;

describe("ConversationDownloadService", () => {
  let directory: string;
  let bed: UploadBed;
  let asked: number[];
  let changed: Map<number, (answer: Answer) => Answer | Promise<Answer>>;

  async function boot(previous: UploadBed | null = null): Promise<void> {
    const started = await bootUploads({
      directory,
      ...(previous === null
        ? {}
        : { api: previous.api, files: previous.files }),
      imports: [CoreConversationDownloadModule],
    });
    bed = started;
  }

  function watchReads(): void {
    const copies = bed.api.conversationCopies;
    const read = copies.readChunk.bind(copies);
    copies.readChunk = async (session: SessionKey, chunk) => {
      asked.push(chunk.seq);
      const answer = await read(session, chunk);
      return (await changed.get(chunk.seq)?.(answer)) ?? answer;
    };
  }

  beforeEach(async () => {
    asked = [];
    changed = new Map();
    directory = await mkdtemp(join(tmpdir(), "verdikt-download-"));
    await writeUploadScript(directory, BOTH);
    await boot();
    watchReads();
    await bed.connect();
  });

  afterEach(async () => {
    await bed.module.close();
    await rm(directory, { recursive: true, force: true });
  });

  function service(): ConversationDownloadService {
    return bed.module.get(ConversationDownloadService);
  }

  async function sent(bytes: Uint8Array): Promise<void> {
    const conversationId = await bed.converse({
      taskId: UPLOAD_TASK,
      file: UPLOAD_FILE,
    });
    bed.files.write(UPLOAD_FILE, bytes);
    await bed.uploads.handle(
      new ConversationKeptEvent(
        UPLOAD_TASK,
        SESSION,
        conversationId,
        UPLOAD_FILE,
      ),
    );
  }

  async function serverSide() {
    return (await service().availabilityOf(UPLOAD_TASK)).get(SESSION);
  }

  async function content(): Promise<Uint8Array | null> {
    const file = await service().fileOf(SESSION);
    return file === null ? null : new Uint8Array(await readFile(file));
  }

  async function prune(chunks: number): Promise<void> {
    const [upload] = await bed.rows();
    if (upload === undefined) throw new Error("nothing was uploaded");
    bed.api.conversations.prune(upload.copyId, chunks);
  }

  it("says the server has a conversation, then brings back every byte of it", async () => {
    const bytes = bytesOf(5 * MIB + 17);
    await sent(bytes);

    await expect(service().availabilityOf(UPLOAD_TASK)).resolves.toEqual(
      new Map([
        [
          SESSION,
          {
            kind: "available",
            bytes: bytes.length,
            updatedAt: expect.any(Date),
          },
        ],
      ]),
    );
    await expect(service().downloadedAmong([SESSION])).resolves.toEqual(
      new Set(),
    );
    await expect(service().download(OF)).resolves.toBe("downloaded");

    expect(Buffer.compare((await content()) ?? new Uint8Array(), bytes)).toBe(
      0,
    );
    await expect(service().downloadedAmong([SESSION])).resolves.toEqual(
      new Set([SESSION]),
    );
  });

  it("shows a downloaded conversation as the last screen of a session whose file is gone", async () => {
    await sent(new Uint8Array(Buffer.from(SAID)));
    const sessions = bed.module.get(SessionService);

    await expect(sessions.lastScreen(SESSION)).resolves.toBeNull();
    await service().download(OF);

    await expect(sessions.lastScreen(SESSION)).resolves.toContain("⏺ Done.");
  });

  it("lists what a downloaded conversation takes, refuses to remove it while its task is on, then removes it", async () => {
    await sent(bytesOf(MIB));
    await service().download(OF);
    const stored = { kind: "conversations", ids: [SESSION] } as const;

    const [listed] = await deviceKindOf(bed.module, "conversations").list();
    expect(listed).toMatchObject({
      id: SESSION,
      taskId: UPLOAD_TASK,
      where: "device",
      comesBack: "no",
      writtenAt: expect.any(Number),
    });
    expect(listed?.bytes).toBeGreaterThanOrEqual(MIB);
    await expect(removeFrom(bed.module, stored)).resolves.toMatchObject({
      count: 0,
    });
    await expect(content()).resolves.not.toBeNull();
    await turnOffTask(bed.module, UPLOAD_TASK);
    await removeFrom(bed.module, stored);

    await expect(content()).resolves.toBeNull();
    await expect(
      deviceKindOf(bed.module, "conversations").list(),
    ).resolves.toEqual([]);
  });

  it("refuses to remove a conversation the server does not have whole", async () => {
    await sent(bytesOf(MIB));
    await service().download(OF);
    await turnOffTask(bed.module, UPLOAD_TASK);
    bed.files.write(UPLOAD_FILE, bytesOf(2 * MIB));

    await expect(
      removeFrom(bed.module, { kind: "conversations", ids: [SESSION] }),
    ).resolves.toMatchObject({ count: 0 });
    await expect(content()).resolves.not.toBeNull();
  });

  it("removes a conversation its organisation does not take, since nothing of it waits to be sent", async () => {
    await sent(bytesOf(MIB));
    await service().download(OF);
    await turnOffTask(bed.module, UPLOAD_TASK);
    bed.files.write(UPLOAD_FILE, bytesOf(2 * MIB));
    await ruleSending(bed.module, {
      orgId: CONNECTED_ORGANISATION_ID,
      rules: { conversations: "never" },
    });

    await expect(
      removeFrom(bed.module, { kind: "conversations", ids: [SESSION] }),
    ).resolves.toMatchObject({ count: 1 });
  });

  it("refuses to remove a conversation the organisation is owed and nothing of was sent", async () => {
    await bed.converse({ taskId: UPLOAD_TASK, file: UPLOAD_FILE });
    await turnOffTask(bed.module, UPLOAD_TASK);
    const unsent = () =>
      bed.module
        .get(DeviceStorageService)
        .removalHeldAmong([{ kind: "conversations", id: SESSION }]);
    await expect(unsent()).resolves.toEqual([]);

    vi.spyOn(
      bed.module.get(DeviceStorageService),
      "pastOwed",
    ).mockResolvedValue(1);

    await expect(unsent()).resolves.toHaveLength(1);
  });

  it("does not ask again for a conversation it has, and asks for it anew once it has grown", async () => {
    await sent(bytesOf(2 * MIB));
    await service().download(OF);
    asked = [];

    await expect(service().download(OF)).resolves.toBe("downloaded");
    expect(asked).toEqual([]);

    await sent(bytesOf(2 * MIB + 5));
    await expect(service().download(OF)).resolves.toBe("downloaded");
    expect((await content())?.length).toBe(2 * MIB + 5);
  });

  it("goes on after a cut from the chunks it has, also after the app started again", async () => {
    const bytes = bytesOf(6 * MIB);
    await sent(bytes);
    changed.set(5, () => ({ ok: false, failure: "unreachable" }));

    await expect(service().download(OF)).resolves.toBe("server-away");
    await expect(content()).resolves.toBeNull();

    asked = [];
    changed.clear();
    await bed.module.close();
    await boot(bed);
    await bed.server.check(CONNECTED_ORGANISATION_ID);
    await expect(service().download(OF)).resolves.toBe("downloaded");

    expect(asked).toEqual([5]);
    expect(Buffer.compare((await content()) ?? new Uint8Array(), bytes)).toBe(
      0,
    );
  });

  it("uses nothing of a conversation with a corrupted chunk, and asks for that chunk again", async () => {
    await sent(bytesOf(3 * MIB));
    changed.set(1, (answer) =>
      answer.ok
        ? {
            ok: true,
            value: { ...answer.value, gzip: answer.value.gzip.slice(0, 40) },
          }
        : answer,
    );

    await expect(service().download(OF)).resolves.toBe("corrupted");
    await expect(content()).resolves.toBeNull();

    asked = [];
    changed.clear();
    await expect(service().download(OF)).resolves.toBe("downloaded");
    expect(asked).toEqual([1]);
  });

  it("fetches again a chunk the disk damaged before the conversation was whole", async () => {
    const bytes = bytesOf(3 * MIB);
    await sent(bytes);
    changed.set(2, () => ({ ok: false, failure: "unreachable" }));
    await service().download(OF);
    changed.clear();
    const folder = join(directory, "downloaded-conversations", SESSION);
    for (const chunks of await readdir(folder)) {
      for (const name of await readdir(join(folder, chunks))) {
        if (name.startsWith("0_")) {
          await writeFile(join(folder, chunks, name), "damaged");
        }
      }
    }
    asked = [];

    await expect(service().download(OF)).resolves.toBe("downloaded");

    expect(asked).toEqual([2, 0]);
    expect(Buffer.compare((await content()) ?? new Uint8Array(), bytes)).toBe(
      0,
    );
  });

  it("downloads once for two calls at the same time", async () => {
    await sent(bytesOf(2 * MIB));

    await expect(
      Promise.all([service().download(OF), service().download(OF)]),
    ).resolves.toEqual(["downloaded", "downloaded"]);

    expect(asked.toSorted((one, other) => one - other)).toEqual([0, 1]);
  });

  it("stops between chunks when the app quits, and says so", async () => {
    await sent(bytesOf(6 * MIB));
    changed.set(0, (answer) => {
      service().beforeApplicationShutdown();
      return answer;
    });

    await expect(service().download(OF)).resolves.toBe("interrupted");
    expect(asked).not.toContain(4);
  });

  it("says a pruned conversation cannot be had, before and in the middle of a download", async () => {
    await sent(bytesOf(2 * MIB));
    changed.set(0, () => ({
      ok: false,
      failure: "refused",
      reason: "chunk-gone",
    }));
    await expect(service().download(OF)).resolves.toBe("pruned");

    await prune(1);

    await expect(serverSide()).resolves.toEqual({ kind: "pruned" });
    await expect(service().download(OF)).resolves.toBe("pruned");
  });

  it("says the server does not keep a conversation it never received, nor one of a session the task does not have", async () => {
    await bed.converse({ taskId: UPLOAD_TASK, file: UPLOAD_FILE });

    await expect(serverSide()).resolves.toEqual({ kind: "not-kept" });
    await expect(service().download(OF)).resolves.toBe("not-kept");
    await expect(
      service().download({ ...OF, sessionId: firstSessionIdOf(SESSION) }),
    ).resolves.toBe("not-kept");
  });

  it("asks nothing of a server for a Personal task", async () => {
    await sent(bytesOf(10));
    await bed.withdraw(UPLOAD_TASK);

    await expect(serverSide()).resolves.toEqual({ kind: "not-shared" });
    await expect(service().download(OF)).resolves.toBe("not-shared");
  });

  it("tells a task of an organisation this computer is signed out of from a personal one", async () => {
    await sent(bytesOf(10));
    vi.spyOn(bed.module.get(ServerService), "membership").mockResolvedValue(
      null,
    );
    await expect(serverSide()).resolves.toEqual({ kind: "not-shared" });

    vi.spyOn(bed.module.get(SyncService), "isAttached").mockResolvedValue(true);

    await expect(serverSide()).resolves.toEqual({ kind: "signed-out" });
    await expect(service().download(OF)).resolves.toBe("signed-out");
    await expect(
      service().bringBack(OF, () => Promise.resolve("put-back")),
    ).resolves.toBe("unreachable");
  });

  it("tells an older server from one out of reach, a downloaded conversation staying readable", async () => {
    await sent(bytesOf(10));
    await service().download(OF);

    await bed.script({ features: [CONVERSATIONS_FEATURE] });
    await bed.server.check(CONNECTED_ORGANISATION_ID);
    await expect(serverSide()).resolves.toEqual({ kind: "server-outdated" });

    await bed.script({ ...BOTH, answers: "unreachable" });
    await bed.server.check(CONNECTED_ORGANISATION_ID);
    await expect(serverSide()).resolves.toEqual({ kind: "server-away" });
    await expect(content()).resolves.toEqual(bytesOf(10));
  });

  it("tells a session the server ended from a server out of reach", async () => {
    await sent(bytesOf(10));
    vi.spyOn(bed.api.conversationCopies, "list").mockResolvedValue({
      ok: false,
      failure: "unauthorized",
    });

    await expect(serverSide()).resolves.toEqual({ kind: "signed-out" });
  });

  describe("for a resume", () => {
    const put: string[] = [];

    beforeEach(() => {
      put.length = 0;
    });

    async function putBack({ file }: BroughtConversation): Promise<"put-back"> {
      put.push(await readFile(file, "utf8"));
      return "put-back";
    }

    it("hands over the whole conversation, then keeps no download of it", async () => {
      await sent(new Uint8Array(Buffer.from(SAID)));

      await expect(service().bringBack(OF, putBack)).resolves.toBe("put-back");

      expect(put).toEqual([SAID]);
      await expect(service().fileOf(SESSION)).resolves.toBeNull();
    });

    it("hands over a conversation downloaded before while the server is out of reach", async () => {
      await sent(new Uint8Array(Buffer.from(SAID)));
      await service().download(OF);
      await bed.script({ ...BOTH, answers: "unreachable" });
      await bed.server.check(CONNECTED_ORGANISATION_ID);

      await expect(service().bringBack(OF, putBack)).resolves.toBe("put-back");

      expect(put).toEqual([SAID]);
    });

    it("keeps the download when it could not be put back", async () => {
      await sent(new Uint8Array(Buffer.from(SAID)));

      await expect(
        service().bringBack(OF, () => Promise.reject(new Error("disk full"))),
      ).rejects.toThrow("disk full");

      await expect(content()).resolves.not.toBeNull();
    });

    it("says so when the server is too old to give one", async () => {
      await sent(bytesOf(10));
      await bed.script({ features: [CONVERSATIONS_FEATURE] });
      await bed.server.check(CONNECTED_ORGANISATION_ID);

      await expect(service().bringBack(OF, putBack)).resolves.toBe("outdated");
    });

    it("tells a server out of reach from one that has no such conversation", async () => {
      await sent(bytesOf(10));
      await bed.script({ ...BOTH, answers: "unreachable" });
      await bed.server.check(CONNECTED_ORGANISATION_ID);
      await expect(service().bringBack(OF, putBack)).resolves.toBe(
        "unreachable",
      );

      await bed.script(BOTH);
      await bed.server.check(CONNECTED_ORGANISATION_ID);
      await prune(1);
      await expect(service().bringBack(OF, putBack)).resolves.toBe("gone");
      expect(put).toEqual([]);
    });
  });
});
