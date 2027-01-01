import { createHash } from "node:crypto";
import {
  chmod,
  mkdir,
  mkdtemp,
  readdir,
  readFile,
  realpath,
  rm,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { gzipSync } from "node:zlib";

import { ConversationKeptEvent } from "@repo/core/modules/session/domain/session/conversation-kept.event";
import { StorageMovingService } from "@repo/core/modules/storage-move/services/storage-moving/storage-moving.service";
import { UPLOAD_TASK } from "@repo/core/test-utils/conversation-upload-testing";
import { CONNECTED_ORGANISATION_ID } from "@repo/core/test-utils/server-testing";
import {
  SIDE_FEATURES,
  SIDE_SESSION,
} from "@repo/core/test-utils/side-files-testing";
import {
  bootStorageMoves,
  DAY_MS,
  type StorageMoveBed,
} from "@repo/core/test-utils/storage-move-testing";
import {
  CONVERSATION_DELETION_FEATURE,
  STORAGE_POLICIES_FEATURE,
} from "@repo/server-contract/protocol";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const WHOLE =
  '{"type":"user","text":"one"}\n{"type":"assistant","text":"two"}\n';
const TAIL = '{"type":"user","text":"three"}\n';
const SIDE = "tool-results/call-1.txt";
const OUTPUT = "a large output";

describe("what could lose a session that moves", () => {
  let directory: string;
  let bed: StorageMoveBed;

  beforeEach(async () => {
    directory = await realpath(await mkdtemp(join(tmpdir(), "verdikt-loss-")));
    bed = await bootStorageMoves(directory);
  });

  afterEach(async () => {
    await bed.side.close();
    await rm(directory, { recursive: true, force: true });
  });

  async function archived(
    text = WHOLE,
    side: string | null = SIDE,
  ): Promise<void> {
    await bed.side.converse(text);
    if (side !== null) {
      await bed.side.write(side, OUTPUT);
    }
    await bed.side.kept();
    await bed.archive();
    await bed.choose({ type: "device", settings: { removeAgentFiles: true } });
  }

  async function moved(): Promise<void> {
    await bed.moveAfter(0);
    await bed.pass({ days: 7.1 });
    if ((await bed.row())?.state !== "moved" || (await bed.hasFile())) {
      throw new Error("the session did not move with its agent's files");
    }
  }

  async function appended(text: string): Promise<void> {
    await mkdir(dirname(bed.side.file), { recursive: true });
    await writeFile(bed.side.file, text, { flag: "a" });
  }

  const main = (): Promise<string> => readFile(bed.side.file, "utf8");

  async function asides(): Promise<string[]> {
    const folder = dirname(bed.side.file);
    const names = (await readdir(folder)).filter((name) =>
      name.includes(".aside-"),
    );
    return Promise.all(
      names.map((name) => readFile(join(folder, name), "utf8")),
    );
  }

  async function sentOnly(text: string): Promise<void> {
    await appended(text);
    bed.side.uploads.files.write(bed.side.file, Buffer.from(await main()));
    await bed.side.uploads.uploads.handle(
      new ConversationKeptEvent(
        UPLOAD_TASK,
        SIDE_SESSION,
        bed.side.conversationId,
        bed.side.file,
      ),
    );
    await bed.side.settle();
  }

  describe("before anything left", () => {
    it("a fragment in the place of the conversation does not replace the copy kept here", async () => {
      await archived(WHOLE, null);
      await rm(bed.side.file);
      await appended(TAIL);
      await bed.moveAfter(0);
      await bed.pass({ days: 7.1 });

      expect((await bed.row())?.state).toBe("staying");
      const kept = await bed.store.keptWhole(
        SIDE_SESSION,
        bed.side.conversationId,
      );
      const pieces: Uint8Array[] = [];
      for await (const piece of bed.store.readKept(SIDE_SESSION, {
        copy: kept?.copy ?? "",
        path: null,
      })) {
        pieces.push(piece);
      }
      expect(Buffer.concat(pieces).toString("utf8")).toBe(WHOLE);
    });

    it("a server that holds more than this device is not sent the shorter one", async () => {
      await archived(WHOLE, null);
      await sentOnly(TAIL);
      await bed.side.uploads.files.remove(bed.side.file);
      await rm(bed.side.file);
      await bed.moveAfter(0);
      await bed.pass({ days: 7.1 });

      expect(await bed.row()).toMatchObject({
        state: "staying",
        reason: "copy-differs",
      });
      const { conversations } = bed.side.uploads.api;
      expect(
        conversations.heldRaw().map((raw) => Buffer.from(raw).toString("utf8")),
      ).toEqual([`${WHOLE}${TAIL}`]);
    });

    it("a file that changes while it is kept again is not taken for the whole", async () => {
      await archived(WHOLE, null);
      await bed.choose({
        type: "device",
        settings: { removeAgentFiles: false },
      });
      await bed.moveAfter(0);
      await bed.pass({ days: 7.1 });
      expect((await bed.row())?.state).toBe("moved");
      const { store } = bed;
      const keep = store.keep.bind(store);
      vi.spyOn(store, "keep").mockImplementationOnce(async (...asked) => {
        await rm(bed.side.file);
        await appended(TAIL);
        return keep(...asked);
      });

      await bed.bringBack();

      expect(await main()).toBe(WHOLE);
      expect(await asides()).toEqual([TAIL]);
    });
  });

  describe("a fragment written where the conversation was", () => {
    it("is set aside for the whole that was proven, and never preferred to it", async () => {
      await archived(WHOLE, null);
      await moved();
      await appended(TAIL);

      await expect(bed.bringBack()).resolves.toBe("back");
      expect(await main()).toBe(WHOLE);
      expect(await asides()).toEqual([TAIL]);

      bed.side.uploads.files.write(bed.side.file, Buffer.from(await main()));
      await bed.side.kept();
      await bed.side.settle();
      await bed.side.lose();
      await expect(bed.askedBack()).resolves.toBe("put-back");
      expect(await main()).toBe(WHOLE);
    });

    it("is replaced by the whole in the next pass, which finds it kept", async () => {
      await archived(WHOLE, null);
      await moved();
      await appended(TAIL);
      await bed.side.copied();

      await bed.moves.run();

      expect((await bed.row())?.isMoved).toBe(false);
      expect(await main()).toBe(WHOLE);
      expect(await asides()).toEqual([TAIL]);
    });

    it("is set aside before its session goes on", async () => {
      await archived(WHOLE, null);
      await moved();
      await appended(TAIL);

      await bed.goesOn();

      expect(await main()).toBe(WHOLE);
    });
  });

  describe("a file its server gives damaged", () => {
    it("is asked for again, and the session stays known to be there", async () => {
      await archived();
      await moved();
      const mend = bed.changeWhatIsRead(
        () => Buffer.from("damaged"),
        (raw) => raw.toString() === OUTPUT,
      );

      await expect(bed.broughtBackFromScreen()).resolves.toMatchObject({
        count: 0,
        stayed: [
          {
            ref: { kind: "conversations", id: SIDE_SESSION },
            reason: "damaged",
          },
        ],
      });
      await expect(bed.leave(false)).rejects.toMatchObject({
        code: "SYNC.ONLY_ON_SERVER",
      });
      mend();

      await expect(bed.broughtBackFromScreen()).resolves.toMatchObject({
        count: 1,
        missing: [],
      });
      expect((await bed.side.read(SIDE)).toString()).toBe(OUTPUT);
    });

    it("is told apart when bringing it back breaks", async () => {
      await archived();
      await moved();
      const mend = bed.changeWhatIsRead(() => {
        throw new Error("the disk is full");
      });

      await expect(bed.broughtBackFromScreen()).resolves.toMatchObject({
        count: 0,
        stayed: [{ ref: { id: SIDE_SESSION }, reason: "failed" }],
      });
      mend();
      await expect(bed.broughtBackFromScreen()).resolves.toMatchObject({
        count: 1,
        stayed: [],
      });
    });

    it("is named once the server deleted it for good", async () => {
      await archived();
      await moved();
      bed.prunesBeside();

      await expect(bed.broughtBackFromScreen()).resolves.toMatchObject({
        count: 1,
        missing: [SIDE],
      });
      expect(await main()).toBe(WHOLE);
    });
  });

  describe("a power cut", () => {
    it("that takes the move back does not make it forget what is only there", async () => {
      await archived();
      await bed.moveAfter(0);
      let undone = 0;
      const write = bed.repository.saveDurably.bind(bed.repository);
      vi.spyOn(bed.repository, "saveDurably").mockImplementation((move) => {
        if (move.isMoved && undone === 0) {
          undone += 1;
          return Promise.resolve();
        }
        return write(move);
      });
      await bed.pass({ days: 7.1 });
      expect(undone).toBe(1);

      await bed.module.get(StorageMovingService).onApplicationBootstrap();

      expect((await bed.row())?.state).toBe("moved");
      await expect(bed.leave(false)).rejects.toMatchObject({
        code: "SYNC.ONLY_ON_SERVER",
      });
    });
  });

  describe("a task given back to Personal on another device", () => {
    it("comes back first, and only then lets its server delete it", async () => {
      await archived();
      await bed.side.uploads.script({
        features: [
          ...SIDE_FEATURES,
          STORAGE_POLICIES_FEATURE,
          CONVERSATION_DELETION_FEATURE,
        ],
      });
      await moved();

      await bed.returnedElsewhere();

      expect(await main()).toBe(WHOLE);
      expect((await bed.side.read(SIDE)).toString()).toBe(OUTPUT);
    });

    it("is deleted by its server only when the user, here, said to leave it behind", async () => {
      await archived();
      const features = [
        ...SIDE_FEATURES,
        STORAGE_POLICIES_FEATURE,
        CONVERSATION_DELETION_FEATURE,
      ];
      await bed.side.uploads.script({ features });
      await moved();
      const held = () =>
        bed.side.uploads.api.conversations.copiesOf(UPLOAD_TASK).length;
      await bed.side.uploads.server.callConversationUploads({
        orgId: CONNECTED_ORGANISATION_ID,
        send: (uploads, session) => uploads.deleteCopies(session, UPLOAD_TASK),
        refusals: { unfinished: () => ({ value: null }) },
      });
      expect(held()).toBe(1);

      await bed.side.uploads.script({ answers: "unreachable" });
      await bed.restore();
      await bed.returnTask(true);
      await bed.side.uploads.script({ features });
      await bed.moves.run();
      await bed.side.settle();

      expect(held()).toBe(0);
      expect(await bed.row()).toBeNull();
    });

    it("stays in its organization while it cannot come back", async () => {
      await archived();
      await moved();
      await bed.side.uploads.script({ answers: "unreachable" });

      await bed.returnedElsewhere();
      expect((await bed.row())?.state).toBe("moved");
      expect(await bed.isInOrganisation()).toBe(true);

      await bed.backInReach();
      await bed.moves.run();
      expect(await bed.isInOrganisation()).toBe(false);
      expect(await main()).toBe(WHOLE);
    });
  });

  it("counts the server's time from the date of the server, whatever this device's clock said", async () => {
    bed.side.uploads.clock.advance(80 * DAY_MS);
    await bed.side.converse(WHOLE);
    await bed.side.kept();
    bed.side.uploads.clock.advance(-80 * DAY_MS);
    await bed.archive();
    bed.rule = { ...bed.rule, maxAgeDays: 30 };
    await bed.side.uploads.server.check(CONNECTED_ORGANISATION_ID);

    await bed.moveAfter(0);

    expect((await bed.row())?.reason).toBe("about-to-be-deleted");
  });

  it("does not take a server that answers nothing but masks for a proof", async () => {
    await archived(WHOLE, null);
    const masks = Buffer.alloc(Buffer.byteLength(WHOLE), "*");
    vi.spyOn(
      bed.side.uploads.api.conversationCopies,
      "readChunk",
    ).mockResolvedValue({
      ok: true,
      value: {
        gzip: new Uint8Array(gzipSync(masks)),
        hash: createHash("sha256").update(masks).digest("hex"),
      },
    });
    await bed.moveAfter(0);
    await bed.pass({ days: 7.1 });

    expect(await bed.row()).toMatchObject({
      state: "staying",
      reason: "secret-forgotten",
    });
  });

  it("brings a last line without a line break back as it was", async () => {
    const text = `${WHOLE}{"type":"assistant","text":"last words"}`;
    await archived(text, null);
    await moved();

    await expect(bed.bringBack()).resolves.toBe("back");

    expect(await main()).toBe(text);
  });

  describe("files that are hard to set aside", () => {
    it("leave even with a name as long as the disk takes", async () => {
      const long = `tool-results/${"x".repeat(240)}.txt`;
      await archived(WHOLE, long);
      await moved();

      await expect(bed.bringBack()).resolves.toBe("back");
      expect((await bed.side.read(long)).toString()).toBe(OUTPUT);
    });

    it("stay in place when one cannot be moved, and say why", async () => {
      await archived();
      await bed.moveAfter(0);
      const folder = dirname(bed.side.pathOf(SIDE));
      await chmod(folder, 0o500);
      try {
        await bed.pass({ days: 7.1 });
        expect(await bed.status()).toMatchObject({
          state: "stays",
          reason: "cannot-set-aside",
        });
        expect(await main()).toBe(WHOLE);
        expect((await bed.side.read(SIDE)).toString()).toBe(OUTPUT);
        expect(await bed.hasCopy()).toBe(true);
      } finally {
        await chmod(folder, 0o700);
      }
    });
  });
});
