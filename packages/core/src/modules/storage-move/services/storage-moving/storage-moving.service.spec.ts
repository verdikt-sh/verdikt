import { createHash } from "node:crypto";
import { mkdtemp, realpath, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { gzipSync } from "node:zlib";

import { ModuleRef } from "@nestjs/core";
import { StorageMoveAggregate } from "@repo/core/modules/storage-move/domain/storage-move/storage-move.aggregate";
import { StorageMovingService } from "@repo/core/modules/storage-move/services/storage-moving/storage-moving.service";
import { conversationsOfAgent } from "@repo/core/test-utils/agent-testing";
import { UPLOAD_TASK } from "@repo/core/test-utils/conversation-upload-testing";
import { backWithRulesUnread } from "@repo/core/test-utils/sending-testing";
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
import { STORAGE_POLICIES_FEATURE } from "@repo/server-contract/protocol";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

interface Outcome {
  state: string | null;
  reason: string | null;
  leavesAt: number | null;
  hasCopy: boolean;
}

const STAYS = { state: "stays", leavesAt: null, hasCopy: true };

const LISTING_HELD_MS = 60_000;

describe("StorageMovingService", () => {
  let directory: string;
  let bed: StorageMoveBed;

  beforeEach(async () => {
    directory = await realpath(await mkdtemp(join(tmpdir(), "verdikt-move-")));
    bed = await bootStorageMoves(directory);
    await bed.side.converse();
    await bed.side.write("tool-results/call-1.txt", "a large output");
    await bed.side.kept();
    await bed.archive();
  });

  afterEach(async () => {
    await bed.side.close();
    await rm(directory, { recursive: true, force: true });
  });

  it("moves the conversation of an archived task seven days after it was proven, and brings it back whole", async () => {
    await bed.moveAfter(0);
    expect(await bed.status()).toMatchObject({ state: "waits", reason: null });
    expect(await bed.hasCopy()).toBe(true);

    await bed.pass({ days: 6 });
    expect(await bed.hasCopy()).toBe(true);

    await bed.pass({ days: 1.1 });
    expect(await bed.status()).toMatchObject({ state: "moved", reason: null });
    expect(await bed.hasCopy()).toBe(false);
    expect(await bed.hasFile()).toBe(true);

    await bed.loseAgentFile();
    await expect(bed.bringBack()).resolves.toBe("back");
    expect(await bed.hasCopy()).toBe(true);
    expect(await bed.hasFile()).toBe(true);
    expect((await bed.side.read("tool-results/call-1.txt")).toString()).toBe(
      "a large output",
    );
  });

  async function moved(): Promise<void> {
    await bed.moveAfter(0);
    await bed.pass({ days: 7.1 });
    if (await bed.hasCopy()) {
      throw new Error("the conversation did not move");
    }
  }

  async function later(): Promise<Outcome> {
    await bed.pass({ days: 8 });
    const status = await bed.status();
    return {
      state: status?.state ?? null,
      reason: status?.reason ?? null,
      leavesAt: status?.leavesAt ?? null,
      hasCopy: await bed.hasCopy(),
    };
  }

  it("counts as only on the server what its agent no longer holds whole, and nothing else", async () => {
    await moved();
    await expect(bed.onlyThere()).resolves.toEqual([]);
    await expect(bed.placedOnServer()).resolves.toEqual([]);

    await loseSide();

    await expect(bed.onlyThere()).resolves.toEqual([SIDE_SESSION]);
    bed.side.uploads.clock.advance(LISTING_HELD_MS);
    await expect(bed.placedOnServer()).resolves.toEqual([SIDE_SESSION]);
  });

  it("deletes the agent's own files only when the user asked for it, and brings them back too", async () => {
    await bed.choose({ type: "device", settings: { removeAgentFiles: true } });
    await moved();

    expect(await bed.hasFile()).toBe(false);
    await expect(
      bed.side.read("tool-results/call-1.txt"),
    ).rejects.toMatchObject({ code: "ENOENT" });

    await expect(bed.bringBack()).resolves.toBe("back");
    expect(await bed.hasFile()).toBe(true);
    expect((await bed.side.read("tool-results/call-1.txt")).toString()).toBe(
      "a large output",
    );
    await bed.moves.run();
    expect(await bed.status()).toMatchObject({ state: "waits" });
  });

  async function agentFilesLeave(): Promise<void> {
    await bed.moves.run();
    await bed.pass({ days: 7.1 });
    expect(await bed.status()).toMatchObject({ state: "moved" });
    expect((await bed.row())?.agentFiles).toBe("removed");
    expect(await bed.hasFile()).toBe(false);
  }

  async function removeAgentFiles(): Promise<void> {
    await bed.choose({ type: "device", settings: { removeAgentFiles: true } });
  }

  it("deletes the agent's own files of what moved before the user asked for it, even when the app had not looked yet", async () => {
    await moved();
    await removeAgentFiles();
    const restarted = await bed.module
      .get(ModuleRef)
      .create(StorageMovingService);
    await restarted.run();

    await agentFilesLeave();
    expect(await bed.hasCopy()).toBe(false);
  });

  it("tries again to delete the agent's own files after a pass that could not, until it is done", async () => {
    await moved();
    await loseSide();
    await bed.side.uploads.script({ answers: "unreachable" });
    await removeAgentFiles();
    await bed.moves.run();
    expect(await bed.row()).toMatchObject({
      state: "moved",
      agentFiles: "kept",
    });

    await bed.backInReach();
    await bed.pass({ days: 0 });

    await agentFilesLeave();
  });

  it("brings nothing back for the agent's own files once the agent removed them itself", async () => {
    await moved();
    await bed.loseAgentFile();
    await removeAgentFiles();
    await bed.moves.run();

    expect((await bed.row())?.state).toBe("moved");
  });

  async function loseSide(): Promise<void> {
    await rm(bed.side.pathOf("tool-results/call-1.txt"));
  }

  it("brings back what was beside a conversation when only its main file stayed", async () => {
    await moved();
    await loseSide();
    expect(await bed.hasFile()).toBe(true);

    await expect(bed.bringBack()).resolves.toBe("back");

    expect((await bed.side.read("tool-results/call-1.txt")).toString()).toBe(
      "a large output",
    );
  });

  it("does not take a conversation for back while what was beside it is still only on the server", async () => {
    await moved();
    await loseSide();
    await bed.side.uploads.script({ answers: "unreachable" });

    await expect(bed.bringBack()).resolves.toBe("unreachable");
    await bed.moves.run();

    expect((await bed.row())?.state).toBe("moved");
  });

  it("tells the server which copy is the only one, then that it no longer is", async () => {
    const copyId = await bed.side.copyId();
    const told: [string[], boolean][] = [];
    const copies = bed.side.uploads.api.conversationCopies;
    const mark = copies.markMoved.bind(copies);
    vi.spyOn(copies, "markMoved").mockImplementation((session, marked) => {
      told.push([[...marked.copyIds], marked.isMoved]);
      return mark(session, marked);
    });

    await moved();
    expect(told).toEqual([[[copyId], true]]);

    await bed.bringBack();
    await bed.moves.run();
    expect(told).toEqual([
      [[copyId], true],
      [[copyId], false],
    ]);
  });

  it("sends first a conversation that was never sent", async () => {
    await bed.side.converse('{"type":"user","text":"once more"}\n');
    await bed.side.copied();

    await bed.moveAfter(0);

    expect(await bed.status()).toMatchObject({ state: "waits", reason: null });
  });

  it.each([
    { rule: "never", leaves: false },
    { rule: "required", leaves: true },
  ] as const)(
    "sends no conversation a move waits for before the sending rules are read again ($rule)",
    async ({ rule, leaves }) => {
      const { uploads } = bed.side;
      const before = uploads.api.chunks.length;
      const read = await backWithRulesUnread({
        module: bed.module,
        orgId: CONNECTED_ORGANISATION_ID,
        kind: "conversations",
        features: [...SIDE_FEATURES, STORAGE_POLICIES_FEATURE],
        was: "required",
        rule,
        script: (changes) => uploads.script(changes),
        meanwhile: async () => {
          await bed.side.converse('{"type":"user","text":"once more"}\n');
          await bed.side.copied();
        },
      });

      await bed.moveAfter(0);
      await bed.side.settle();
      expect(await bed.status()).toMatchObject({ reason: "not-sent" });
      expect(uploads.api.chunks).toHaveLength(before);

      await read();
      await bed.moves.run();
      await bed.side.settle();
      expect(uploads.api.chunks.length > before).toBe(leaves);
    },
  );

  it("moves nothing before the days the rule gives, nor once it is turned off", async () => {
    await bed.moveAfter(30);
    expect(await bed.status()).toBeNull();
    await bed.pass({ days: 31 });
    expect(await bed.status()).toMatchObject({ state: "waits" });

    await bed.moveAfter(null);
    await bed.pass({ days: 30 });
    expect(await bed.status()).toBeNull();
    expect(await bed.hasCopy()).toBe(true);
  });

  it("counts among what would move what only waits for the rest to be sent, which the user is asked about", async () => {
    await bed.side.choose(false);

    const { count, stays } = await bed.previewed();

    expect(count).toBe(1);
    expect(stays).toEqual([]);
  });

  it("keeps what the user always keeps here", async () => {
    await bed.choose({
      type: "pin",
      items: [{ kind: "conversations", id: SIDE_SESSION }],
    });
    await bed.moveAfter(0);
    await bed.pass({ days: 8 });

    expect(await bed.status()).toBeNull();
    expect(await bed.hasCopy()).toBe(true);
  });

  it.each<[string, () => Promise<void>]>([
    ["by default", () => Promise.resolve()],
    ["once the user chose it", () => bed.moveAfter(null)],
  ])("keeps every conversation here %s, however long", async (_, prepare) => {
    await prepare();

    await bed.pass({ days: 400 });

    expect(await bed.hasCopy()).toBe(true);
    expect(await bed.row()).toBeNull();
  });

  it.each([
    ["with its server in reach", {}],
    ["as its server drops", { answers: "unreachable" as const }],
  ])(
    "puts back what is leaving when it is kept for good at that very moment, %s",
    async (_case, answer) => {
      await bed.moveAfter(0);
      const reasons: unknown[] = [];
      const save = bed.repository.save.bind(bed.repository);
      vi.spyOn(bed.repository, "save").mockImplementation((moves) => {
        reasons.push(
          moves instanceof StorageMoveAggregate ? moves.reason : null,
        );
        return save(moves);
      });
      const setAside = bed.leaving.setAside.bind(bed.leaving);
      vi.spyOn(bed.leaving, "setAside").mockImplementationOnce(
        async (...asked) => {
          const aside = await setAside(...asked);
          await bed.choose({
            type: "pin",
            items: [{ kind: "conversations", id: SIDE_SESSION }],
          });
          await bed.side.uploads.script(answer);
          await bed.side.uploads.server
            .check(CONNECTED_ORGANISATION_ID)
            .catch(() => null);
          return aside;
        },
      );

      await bed.pass({ days: 8 });

      expect(await bed.hasCopy()).toBe(true);
      expect((await bed.row())?.isMoved ?? false).toBe(false);
      expect(reasons).toContain("no-longer-asked");
    },
  );

  it("does not let a removal act on what is leaving, which is whole once put back", async () => {
    await bed.moveAfter(0);
    const removed: number[] = [];
    const setAside = bed.leaving.setAside.bind(bed.leaving);
    vi.spyOn(bed.leaving, "setAside").mockImplementationOnce(
      async (...asked) => {
        const aside = await setAside(...asked);
        const { count } = await bed.removeNow();
        removed.push(count);
        await bed.choose({
          type: "choose",
          scope: CONNECTED_ORGANISATION_ID,
          keep: { conversations: null },
          send: {},
        });
        return aside;
      },
    );

    await bed.pass({ days: 8 });

    expect(removed).toEqual([0]);
    expect(await bed.hasCopy()).toBe(true);
    expect(await bed.hasFile()).toBe(true);
  });

  describe("stays on this device", () => {
    it("while its session runs", async () => {
      await bed.moveAfter(0);
      await bed.turn("on");

      expect(await later()).toEqual({ reason: "open", ...STAYS });
    });

    it("while what is beside it is not sent", async () => {
      await bed.moveAfter(0);
      await bed.side.choose(false);

      expect(await later()).toEqual({ reason: "rest-off", ...STAYS });
    });

    it("while the server is out of reach", async () => {
      await bed.moveAfter(0);
      await bed.side.uploads.script({ answers: "unreachable" });

      expect(await later()).toMatchObject({
        state: "waits",
        reason: "unreachable",
        hasCopy: true,
      });
    });

    it("while the server would delete it soon after", async () => {
      await bed.moveAfter(0);
      bed.rule = { ...bed.rule, afterArchiveDays: 30 };

      expect(await later()).toEqual({
        reason: "about-to-be-deleted",
        ...STAYS,
      });
    });

    it("while a stricter rule waits on the server", async () => {
      await bed.moveAfter(0);
      const { pending: _pending, ...replaces } = bed.rule;
      bed.rule = {
        ...bed.rule,
        keep: false,
        pending: { effectiveAt: "2099-01-01T00:00:00.000Z", replaces },
      };

      expect(await later()).toEqual({ reason: "not-kept-by-server", ...STAYS });
    });

    it("while the server gives back something else", async () => {
      await bed.moveAfter(0);
      bed.side.uploads.api.conversationCopies.readChunk = async () => ({
        ok: true,
        value: {
          gzip: new Uint8Array(gzipSync("something else")),
          bytes: 14,
          startsAt: 0,
          hash: createHash("sha256").update("something else").digest("hex"),
        },
      });

      expect(await later()).toEqual({ reason: "copy-differs", ...STAYS });
    });

    it("while its agent could not go on from what the server gives", async () => {
      Object.assign(conversationsOfAgent(bed.module), {
        continuesFromServer: false,
      });
      await bed.moveAfter(0);

      expect(await later()).toEqual({
        reason: "agent-cannot-continue",
        ...STAYS,
      });
    });

    it("while its task is back in Personal", async () => {
      await bed.side.uploads.withdraw(UPLOAD_TASK);
      await bed.choose({
        type: "choose",
        scope: "personal",
        keep: { conversations: 0 },
        send: {},
      });

      expect(await later()).toEqual({ reason: "personal", ...STAYS });
    });
  });

  describe("when the app stops while an item leaves", () => {
    beforeEach(async () => {
      await bed.moveAfter(0);
      const save = bed.repository.save.bind(bed.repository);
      vi.spyOn(bed.repository, "save").mockImplementation((moves) =>
        moves instanceof StorageMoveAggregate && moves.isMoved
          ? Promise.reject(new Error("the app stopped"))
          : save(moves),
      );
      vi.spyOn(bed.repository, "saveDurably").mockImplementation((move) =>
        bed.repository.save(move),
      );
      vi.spyOn(bed.leaving, "putBack").mockRejectedValue(
        new Error("the app stopped"),
      );
      await bed.pass({ days: 8 });
      vi.mocked(bed.repository.save).mockRestore();
      vi.mocked(bed.repository.saveDurably).mockRestore();
    });

    it("puts everything back at the next start", async () => {
      expect((await bed.row())?.state).toBe("leaving");
      expect(await bed.hasCopy()).toBe(false);

      vi.mocked(bed.leaving.putBack).mockRestore();
      await bed.module.get(StorageMovingService).onApplicationBootstrap();

      expect((await bed.row())?.state).toBe("staying");
      expect(await bed.hasCopy()).toBe(true);
      expect(await bed.hasFile()).toBe(true);
    });

    it("never forgets what is set aside while it cannot be put back, and puts it back at the next pass that can", async () => {
      await bed.moves.run();
      expect((await bed.row())?.state).toBe("leaving");

      vi.mocked(bed.leaving.putBack).mockRestore();
      await bed.moves.run();

      expect((await bed.row())?.state).toBe("waiting");
      expect(await bed.hasCopy()).toBe(true);
    });
  });

  it("says a moved conversation is lost once the server no longer has it", async () => {
    await bed.choose({ type: "device", settings: { removeAgentFiles: true } });
    await moved();
    await bed.side.uploads.server.offered.markMoved({
      orgId: CONNECTED_ORGANISATION_ID,
      copyIds: [await bed.side.copyId()],
      isMoved: false,
    });
    await bed.side.uploads.server.callConversationUploads({
      orgId: CONNECTED_ORGANISATION_ID,
      send: (uploads, session) => uploads.deleteCopies(session, UPLOAD_TASK),
      refusals: { unfinished: () => ({ value: null }) },
    });

    await bed.pass({ days: 2 });

    expect((await bed.row())?.isLost).toBe(true);
    await expect(bed.bringBack()).resolves.toBe("gone");
    expect(await bed.status()).toMatchObject({ state: "moved" });
  });

  it("brings the conversations of a restored task back", async () => {
    await moved();

    await bed.restore();

    await vi.waitFor(async () => {
      expect(await bed.hasCopy()).toBe(true);
    });
    await vi.waitFor(async () => {
      expect(await bed.status()).toBeNull();
    });
  });

  describe("before the organisation is left", () => {
    it("keeps again, without asking, the conversation its agent still holds whole", async () => {
      await moved();

      await bed.leave(false);

      await vi.waitFor(async () => {
        expect(await bed.row()).toBeNull();
      });
      expect(await bed.hasCopy()).toBe(true);
    });

    it("never forgets a conversation it could not keep again", async () => {
      await moved();
      const { store } = bed;
      vi.spyOn(store, "keep").mockRejectedValue(new Error("the disk is full"));

      await bed.leave(false);
      await vi.waitFor(() => {
        expect(store.keep).toHaveBeenCalledWith(
          SIDE_SESSION,
          expect.anything(),
        );
      });

      expect((await bed.row())?.state).toBe("moved");
    });

    it("refuses when what was beside a conversation is only on the server, though its agent holds the rest", async () => {
      await moved();
      await loseSide();

      await expect(bed.leave(false)).rejects.toMatchObject({
        code: "SYNC.ONLY_ON_SERVER",
      });
    });

    it("refuses while a conversation is only on its server, and leaves once told so", async () => {
      await removeAgentFiles();
      await moved();

      await expect(bed.leave(false)).rejects.toMatchObject({
        code: "SYNC.ONLY_ON_SERVER",
        metadata: { count: 1 },
      });
      await bed.leave(true);
      await vi.waitFor(async () => {
        expect(await bed.row()).toBeNull();
      });
    });

    it("lets nothing leave this device while the organisation is being left", async () => {
      await bed.moveAfter(0);
      bed.side.uploads.clock.advance(8 * DAY_MS);
      const moving = bed.module.get(StorageMovingService);

      await moving.whileNothingLeaves(CONNECTED_ORGANISATION_ID, async () => {
        await bed.moves.run();
        expect(await bed.hasCopy()).toBe(true);
        expect((await bed.row())?.state).toBe("waiting");
      });
      await bed.pass({ days: 0 });

      expect(await bed.hasCopy()).toBe(false);
    });

    it("counts what leaves at the very moment the organisation is left", async () => {
      await removeAgentFiles();
      await bed.moveAfter(0);
      bed.side.uploads.clock.advance(8 * DAY_MS);
      await bed.side.uploads.server.check(CONNECTED_ORGANISATION_ID);
      const { promise: aside, resolve } = Promise.withResolvers<void>();
      const setAside = bed.leaving.setAside.bind(bed.leaving);
      vi.spyOn(bed.leaving, "setAside").mockImplementation((...asked) => {
        resolve();
        return setAside(...asked);
      });
      const pass = bed.moves.run();
      await aside;

      await expect(bed.leave(false)).rejects.toMatchObject({
        code: "SYNC.ONLY_ON_SERVER",
      });
      await pass;
    });

    it("does not wait for what leaves another organisation", async () => {
      await bed.moveAfter(0);
      bed.side.uploads.clock.advance(8 * DAY_MS);
      const begun = Promise.withResolvers<void>();
      const goesOn = Promise.withResolvers<void>();
      const setAside = bed.leaving.setAside.bind(bed.leaving);
      vi.spyOn(bed.leaving, "setAside").mockImplementation(async (...asked) => {
        begun.resolve();
        await goesOn.promise;
        return setAside(...asked);
      });
      const pass = bed.moves.run();
      await begun.promise;

      await expect(
        bed.module
          .get(StorageMovingService)
          .whileNothingLeaves("0190a3c2-7b1e-7c00-9000-00000000beef", () =>
            Promise.resolve("left"),
          ),
      ).resolves.toBe("left");

      goesOn.resolve();
      await pass;
      expect(await bed.hasCopy()).toBe(false);
    });

    it("leaves at once when everything came back", async () => {
      await moved();
      await bed.bringBack();

      await expect(bed.leave(false)).resolves.toBeUndefined();
      expect(await bed.hasCopy()).toBe(true);
    });

    it("refuses to return a restored task whose conversation has not come back yet", async () => {
      await bed.choose({
        type: "device",
        settings: { removeAgentFiles: true },
      });
      await moved();
      await bed.side.uploads.script({ answers: "unreachable" });
      await bed.restore();
      await bed.moves.run();

      await expect(bed.returnTask(false)).rejects.toMatchObject({
        code: "SYNC.ONLY_ON_SERVER",
      });
    });
  });
});
