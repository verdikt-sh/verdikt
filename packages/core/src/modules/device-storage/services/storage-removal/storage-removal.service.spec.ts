import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { QueryBus } from "@nestjs/cqrs";
import type { StoredItem } from "@repo/core/modules/device-storage/device-storage.service";
import { PendingRemovalGoneException } from "@repo/core/modules/device-storage/domain/device-storage/device-storage.exceptions";
import type { StorageChoicesChange } from "@repo/core/modules/device-storage/domain/storage-choices/storage-choices.types";
import { GetStorageOverviewQuery } from "@repo/core/modules/device-storage/queries/get-storage-overview/get-storage-overview.query";
import { StoredItemsService } from "@repo/core/modules/device-storage/services/stored-items/stored-items.service";
import {
  ServerService,
  type ServerLink,
  type ServerSession,
} from "@repo/core/modules/server/server.service";
import {
  bootDeviceStorage,
  STORAGE_DAY_MS as DAY,
  type StorageBed,
  storedItem,
} from "@repo/core/test-utils/device-storage-testing";
import { spoilPreference } from "@repo/core/test-utils/preference-testing";
import * as fc from "fast-check";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const ORG = "0193f5a0-7c1e-7a00-8000-000000000001";
const SESSION: ServerSession = {
  organisation: "Northwind",
  organisationId: ORG,
  memberId: "member",
  email: "alex@northwind.dev",
  role: "member",
  documents: null,
  origin: "https://verdikt.northwind.dev",
  host: "verdikt.northwind.dev",
  token: "token",
};
const TASK = "0193f5a0-7c1e-7a00-8000-0000000000a1";
const OTHER_TASK = "0193f5a0-7c1e-7a00-8000-0000000000a2";

function keepRunCode(days: 30 | 90 | null, scope = "default") {
  return {
    type: "choose",
    scope,
    keep: { "run-code": days },
    send: {},
  } as const satisfies StorageChoicesChange;
}

const RUNNING = 7 * 3_600_000;

describe("StorageRemovalService", () => {
  let directory: string;
  let bed: StorageBed;

  function daysAgo(days: number): number {
    return bed.clock.now().getTime() - days * DAY;
  }

  function copy(
    ...[id, days, more = {}]: [string, number, Partial<StoredItem>?]
  ) {
    return storedItem({
      kind: "run-code",
      id,
      archivedAt: daysAgo(days),
      ...more,
    });
  }

  function pathsOf(taskId: string): string[] {
    return (bed.tasks.ignored.get(taskId) ?? []).map(({ path }) => path);
  }

  function holdWorktreeOf(taskId: string): void {
    bed.storage.holdRemovalWith({
      kind: "ignored-files",
      held: (ids) =>
        Promise.resolve(new Set(ids.filter((id) => id === taskId))),
    });
  }

  function reach(link: ServerLink): void {
    vi.spyOn(bed.module.get(ServerService), "connection").mockResolvedValue({
      orgId: ORG,
      session: SESSION,
      link,
      incompatibility: null,
    });
  }

  async function isLimitStuck(): Promise<boolean> {
    const queries = bed.module.get(QueryBus);
    return (await queries.execute(new GetStorageOverviewQuery())).isLimitStuck;
  }

  async function restart(): Promise<void> {
    const { kinds, tasks, clock } = bed;
    const now = clock.now();
    await bed.module.close();
    Object.assign(bed, await bootDeviceStorage(directory, { kinds, tasks }));
    bed.clock.set(now);
  }

  beforeEach(async () => {
    directory = await mkdtemp(join(tmpdir(), "verdikt-storage-removal-"));
    bed = await bootDeviceStorage(directory);
  });

  afterEach(async () => {
    await bed.module.close();
    await rm(directory, { recursive: true, force: true });
  });

  describe("a rule that removes what exists nowhere else", () => {
    it("previews it, waits 7 days, survives a restart, then removes only what was shown", async () => {
      const kind = bed.kind("run-code");
      kind.items = [
        copy("old", 40),
        copy("young", 28),
        copy("open", 40, { archivedAt: null }),
      ];

      await expect(
        bed.removals.previewRule({
          scope: "default",
          keep: { "run-code": 30 },
          inherit: [],
        }),
      ).resolves.toMatchObject({
        count: 1,
        bytes: 10,
        waits: true,
        leavesAt: daysAgo(-7),
        items: [{ id: "old" }],
      });
      await bed.removals.change(keepRunCode(30));
      await expect(bed.removals.pending()).resolves.toMatchObject([
        { kind: "run-code", scope: "default", count: 1, leavesAt: daysAgo(-7) },
      ]);
      await bed.upkeep.run();
      expect(kind.ids()).toEqual(["old", "young", "open"]);

      await restart();
      bed.clock.advance(7 * DAY - 1);
      await bed.upkeep.run();
      expect(kind.ids()).toContain("old");
      bed.clock.advance(1);
      await bed.upkeep.run();

      expect(kind.ids()).toEqual(["young", "open"]);
      await expect(bed.removals.pending()).resolves.toMatchObject([
        { count: 1, leavesAt: daysAgo(-7) },
      ]);
    });

    it("tells on each item when it leaves", async () => {
      bed.kind("run-code").items = [copy("old", 40)];
      await bed.removals.change(keepRunCode(30));

      await expect(
        bed.module.get(StoredItemsService).page({
          kinds: [],
          scope: "default",
          where: null,
          search: "",
          searchKinds: [],
          sort: "size",
          groupBy: "none",
          cursor: null,
          limit: 5,
        }),
      ).resolves.toMatchObject({
        items: [{ id: "old", leavesAt: daysAgo(-7) }],
      });
    });

    it("gives the rule back when undone, and says so when it is too late", async () => {
      const kind = bed.kind("run-code");
      kind.items = [copy("old", 100)];
      await bed.removals.change(keepRunCode(90, ORG));
      kind.items = [copy("old", 100, { organisationId: ORG })];
      await bed.removals.change(keepRunCode(30, ORG));
      const [waiting] = await bed.removals.pending();
      const id = waiting?.id ?? "";

      await bed.removals.undo(id);
      await expect(bed.storage.choices()).resolves.toMatchObject({
        organisations: { [ORG]: { keep: { "run-code": 90 } } },
      });
      await expect(bed.removals.undo(id)).rejects.toThrow(
        PendingRemovalGoneException,
      );
      bed.clock.advance(6 * DAY);
      await bed.upkeep.run();
      expect(kind.ids()).toEqual(["old"]);
    });

    it("goes back to the default when the scope had no rule of its own", async () => {
      bed.kind("run-code").items = [copy("old", 40, { organisationId: ORG })];
      await bed.removals.change(keepRunCode(30, ORG));
      const [waiting] = await bed.removals.pending();
      await bed.removals.undo(waiting?.id ?? "");

      const choices = await bed.storage.choices();
      expect(choices?.organisations).toEqual({});
    });

    it("pins what aged into a rule when its removal is undone", async () => {
      const kind = bed.kind("run-code");
      kind.items = [copy("ageing", 29)];
      await bed.removals.change(keepRunCode(30));
      bed.clock.advance(2 * DAY);
      await bed.upkeep.run();
      const [waiting] = await bed.removals.pending();
      await bed.removals.undo(waiting?.id ?? "");
      bed.clock.advance(30 * DAY);
      await bed.upkeep.run();
      await bed.upkeep.run();

      expect(kind.ids()).toEqual(["ageing"]);
      await expect(bed.storage.choices()).resolves.toMatchObject({
        pinned: [{ kind: "run-code", id: "ageing" }],
      });
    });

    it.each([
      [
        "is pinned",
        async () => {
          await bed.removals.change({
            type: "pin",
            items: [{ kind: "run-code", id: "old" }],
          });
        },
      ],
      [
        "belongs to a task turned on",
        async () => {
          bed.tasks.on.add(TASK);
          await Promise.resolve();
        },
      ],
      [
        "waits to be sent",
        async () => {
          bed.kind("run-code").items = [copy("old", 50, { isWaiting: true })];
          await Promise.resolve();
        },
      ],
      [
        "is under choices that became unreadable",
        async () => {
          await spoilPreference(bed.module, "deviceStorage");
        },
      ],
      [
        "is under a rule made longer",
        async () => {
          await bed.removals.change(keepRunCode(90));
        },
      ],
      [
        "cannot be listed",
        async () => {
          bed.kind("run-code").isUnread = true;
          await Promise.resolve();
        },
      ],
    ])("keeps at the due date what %s", async (_, meanwhile) => {
      const kind = bed.kind("run-code");
      kind.items = [copy("old", 40, { taskId: TASK })];
      await bed.removals.change(keepRunCode(30));
      await expect(bed.removals.pending()).resolves.toHaveLength(1);
      bed.clock.advance(7 * DAY);

      await meanwhile();
      await bed.upkeep.run();

      expect(kind.ids()).toEqual(["old"]);
    });

    it("waits 7 hours of running time as well, and says so, when the clock of the computer jumps", async () => {
      const kind = bed.kind("run-code");
      kind.items = [copy("old", 40)];
      await bed.removals.change(keepRunCode(30));
      bed.clock.set(new Date(bed.clock.now().getTime() + 30 * DAY));
      await bed.upkeep.run();

      expect(kind.ids()).toEqual(["old"]);
      await expect(bed.removals.pending()).resolves.toMatchObject([
        {
          leavesAt: bed.clock.now().getTime() + RUNNING,
          runningLeftMs: RUNNING,
        },
      ]);

      bed.clock.advance(RUNNING - 1);
      await bed.upkeep.run();
      expect(kind.ids()).toEqual(["old"]);
      bed.clock.advance(1);
      await bed.upkeep.run();
      expect(kind.ids()).toEqual([]);
    });

    it("goes on counting its running time after a restart", async () => {
      const kind = bed.kind("run-code");
      kind.items = [copy("old", 40)];
      await bed.removals.change(keepRunCode(30));
      bed.clock.advance(RUNNING - 1);
      await restart();
      bed.clock.set(new Date(bed.clock.now().getTime() + 30 * DAY));
      await bed.upkeep.run();
      expect(kind.ids()).toEqual(["old"]);

      bed.clock.advance(1);
      await bed.upkeep.run();
      expect(kind.ids()).toEqual([]);
    });

    it("leaves after 7 days with an hour of running time in each", async () => {
      const kind = bed.kind("run-code");
      kind.items = [copy("old", 40)];
      await bed.removals.change(keepRunCode(30));
      const leavesAt = bed.clock.now().getTime() + 7 * DAY;
      for (let day = 0; day < 7; day += 1) {
        expect(kind.ids()).toEqual(["old"]);
        await expect(bed.removals.pending()).resolves.toMatchObject([
          { leavesAt, runningLeftMs: null },
        ]);
        bed.clock.advance(RUNNING / 7);
        bed.clock.set(new Date(bed.clock.now().getTime() + DAY - RUNNING / 7));
        await bed.upkeep.run();
      }

      expect(kind.ids()).toEqual([]);
    });

    it("stops in the middle once undone, and removes no more", async () => {
      const kind = bed.kind("run-code");
      kind.items = Array.from({ length: 120 }, (_, index) =>
        copy(`copy-${String(index)}`, 40),
      );
      await bed.removals.change(keepRunCode(30));
      const [waiting] = await bed.removals.pending();
      let undone: Promise<void> = Promise.resolve();
      kind.afterRemovalOf = async () => {
        kind.afterRemovalOf = null;
        undone = bed.removals.undo(waiting?.id ?? "");
        await expect
          .poll(async () => (await bed.storage.choices())?.defaults.keep)
          .toEqual({});
      };
      bed.clock.advance(7 * DAY);
      await bed.upkeep.run();

      await undone;
      expect(kind.items).toHaveLength(119);
      await expect(bed.removals.pending()).resolves.toEqual([]);
    });

    it("leaves what the user pins while the first of them leaves", async () => {
      const kind = bed.kind("run-code");
      kind.items = ["a", "b", "c"].map((id) => copy(id, 40));
      await bed.removals.change(keepRunCode(30));
      let pinning: Promise<void> = Promise.resolve();
      kind.afterRemovalOf = async () => {
        kind.afterRemovalOf = null;
        const pinned = { kind: "run-code", id: "c" } as const;
        pinning = bed.removals.change({ type: "pin", items: [pinned] });
        await expect
          .poll(async () => (await bed.storage.choices())?.pinned)
          .toContainEqual(pinned);
      };
      bed.clock.advance(7 * DAY);
      await bed.upkeep.run();

      await pinning;
      expect(kind.ids()).toEqual(["c"]);
    });

    it("waits again for what a stricter rule adds while another kind is removed", async () => {
      const backups = bed.kind("backups");
      const kind = bed.kind("uncommitted-files");
      const keep = (rule: { backups: 1 } | { "uncommitted-files": 30 | 90 }) =>
        bed.removals.change({
          type: "choose",
          scope: "default",
          keep: rule,
          send: {},
        });
      backups.items = [1, 2].map((at) =>
        storedItem({ kind: "backups", id: `b${String(at)}`, writtenAt: at }),
      );
      kind.items = [100, 50].map((days) =>
        storedItem({
          kind: "uncommitted-files",
          id: `${String(days)} days`,
          archivedAt: daysAgo(days),
        }),
      );
      await keep({ backups: 1 });
      bed.clock.advance(1);
      await keep({ "uncommitted-files": 90 });
      const changing: Promise<void>[] = [];
      backups.beforeRemoval = async () => {
        changing.push(keep({ "uncommitted-files": 30 }));
        await vi.waitUntil(async () =>
          (await bed.removals.pending()).some(({ count }) => count === 2),
        );
      };
      bed.clock.advance(7 * DAY);
      await bed.upkeep.run();
      await Promise.all(changing);

      expect(backups.ids()).toEqual(["b2"]);
      expect(kind.ids()).toEqual(["100 days", "50 days"]);
    });

    it("keeps what began to wait to be sent while the removal ran", async () => {
      const kind = bed.kind("run-code");
      const copies = Array.from({ length: 60 }, (_, index) =>
        copy(`copy-${String(index)}`, 40),
      );
      kind.items = copies;
      kind.beforeRemoval = () => {
        kind.items = copies.map((item) => ({ ...item, isWaiting: true }));
        return Promise.resolve();
      };
      await bed.removals.change(keepRunCode(30));
      bed.clock.advance(7 * DAY);
      await bed.upkeep.run();

      expect(kind.items).toHaveLength(10);
    });

    it("keeps waiting for what a removal could not do", async () => {
      const kind = bed.kind("run-code");
      kind.items = [copy("old", 40)];
      await bed.removals.change(keepRunCode(30));
      kind.beforeRemoval = () => Promise.reject(new Error("disk"));
      bed.clock.advance(7 * DAY);
      await bed.upkeep.run();
      await expect(bed.removals.pending()).resolves.toHaveLength(1);

      kind.beforeRemoval = null;
      await bed.upkeep.run();
      expect(kind.ids()).toEqual([]);
    });
  });

  it("removes at once what comes back", async () => {
    const kind = bed.kind("run-code");
    kind.items = [
      copy("rebuilt", 40, { comesBack: "rebuilt" }),
      copy("only-here", 40),
    ];
    await bed.removals.change(keepRunCode(30));

    expect(kind.ids()).toEqual(["only-here"]);
    await expect(bed.removals.pending()).resolves.toMatchObject([{ count: 1 }]);
  });

  it("keeps the newest backups, and none whose age is not known", async () => {
    const kind = bed.kind("backups");
    kind.items = [
      storedItem({ kind: "backups", id: "b1", writtenAt: 1 }),
      storedItem({ kind: "backups", id: "b3", writtenAt: 3 }),
      storedItem({ kind: "backups", id: "b2", writtenAt: 2 }),
      storedItem({ kind: "backups", id: "b?" }),
    ];

    await expect(
      bed.removals.previewRule({
        scope: "default",
        keep: { backups: 2 },
        inherit: [],
      }),
    ).resolves.toMatchObject({ items: [{ id: "b1" }], waits: true });
  });

  describe("the history of the load", () => {
    it("keeps the longer time while a shorter one can still be undone", async () => {
      const kind = bed.kind("load");
      const choose = (load: 30 | 365) =>
        bed.removals.change({
          type: "choose",
          scope: "default",
          keep: { load },
          send: {},
        });
      await expect(bed.storage.loadDays()).resolves.toBe(90);
      await choose(365);
      kind.items = [
        storedItem({ kind: "load", id: "old", writtenAt: daysAgo(200) }),
      ];
      await choose(30);
      await expect(bed.storage.loadDays()).resolves.toBe(365);

      bed.clock.advance(7 * DAY);
      await bed.upkeep.run();
      await expect(bed.storage.loadDays()).resolves.toBe(30);
    });

    it("waits its 7 days from the moment it could be listed, after a restart too", async () => {
      const kind = bed.kind("load");
      kind.isUnread = true;
      kind.items = [
        storedItem({ kind: "load", id: "old", writtenAt: daysAgo(60) }),
      ];
      await bed.removals.change({
        type: "choose",
        scope: "default",
        keep: { load: 30 },
        send: {},
      });

      await expect(bed.storage.loadDays()).resolves.toBe(90);
      await expect(bed.removals.pending()).resolves.toEqual([]);
      bed.clock.advance(8 * DAY);
      await restart();
      await bed.upkeep.run();
      await expect(bed.storage.loadDays()).resolves.toBe(90);

      kind.isUnread = false;
      await bed.upkeep.run();
      await expect(bed.removals.pending()).resolves.toMatchObject([
        { count: 1, leavesAt: bed.clock.now().getTime() + 7 * DAY },
      ]);
      await expect(bed.storage.loadDays()).resolves.toBe(90);
      bed.clock.advance(7 * DAY);
      await bed.upkeep.run();
      await expect(bed.storage.loadDays()).resolves.toBe(30);
    });

    it("trims nothing before 7 days when choices that cannot be read are reset", async () => {
      const kind = bed.kind("load");
      await bed.removals.change({
        type: "choose",
        scope: "default",
        keep: { load: 365 },
        send: {},
      });
      kind.items = [
        storedItem({ kind: "load", id: "old", writtenAt: daysAgo(200) }),
      ];
      await spoilPreference(bed.module, "deviceStorage");
      await bed.removals.change({ type: "reset", scope: "default" });

      await expect(bed.storage.loadDays()).resolves.toBeNull();
      await expect(bed.removals.pending()).resolves.toMatchObject([
        { kind: "load", count: 1 },
      ]);
      bed.clock.advance(7 * DAY);
      await bed.upkeep.run();
      await expect(bed.storage.loadDays()).resolves.toBe(90);
    });

    it("uses a shorter time at once when it removes nothing", async () => {
      bed.kind("load");
      await bed.removals.change({
        type: "choose",
        scope: "default",
        keep: { load: 30 },
        send: {},
      });

      await expect(bed.storage.loadDays()).resolves.toBe(30);
    });
  });

  describe("by hand", () => {
    it("removes what was picked, never what is pinned, in use or only on the server", async () => {
      const kind = bed.kind("run-code");
      bed.tasks.on.add(TASK);
      kind.items = [
        copy("picked", 1),
        copy("other", 1),
        copy("pinned", 1),
        copy("in-use", 1, { taskId: TASK }),
        copy("away", 1, { where: "server" }),
      ];
      await bed.removals.change({
        type: "pin",
        items: [{ kind: "run-code", id: "pinned" }],
      });

      await expect(
        bed.removals.remove(
          ["picked", "pinned", "in-use", "away", "gone"].map((id) => ({
            kind: "run-code",
            id,
          })),
        ),
      ).resolves.toEqual({ bytes: 10, count: 1 });
      expect(kind.ids()).toEqual(["other", "pinned", "in-use", "away"]);
    });

    it("removes nothing under choices it cannot read, nor of a kind that cannot be removed", async () => {
      bed.kind("run-code").items = [copy("old", 1)];
      await expect(
        bed.removals.remove([{ kind: "accounts", id: "a" }]),
      ).rejects.toMatchObject({ code: "DEVICE_STORAGE.NOT_AVAILABLE" });
      await bed.removals.change(keepRunCode(90));
      await spoilPreference(bed.module, "deviceStorage");

      await expect(
        bed.removals.remove([{ kind: "run-code", id: "old" }]),
      ).rejects.toMatchObject({ code: "DEVICE_STORAGE.CHOICES_UNREADABLE" });
    });
  });

  describe("freeing up space", () => {
    it("offers what can go now, and removes the groups asked for", async () => {
      bed.kind("backups").items = [1, 2].map((at) =>
        storedItem({ kind: "backups", id: `b${String(at)}`, writtenAt: at }),
      );
      bed.kind("caches").items = [
        storedItem({ kind: "caches", id: "c", bytes: 5, comesBack: "rebuilt" }),
      ];
      bed.kind("member-documents").items = [
        storedItem({
          kind: "member-documents",
          id: "unread",
          comesBack: "server",
          lastOpenedAt: daysAgo(3),
        }),
        storedItem({
          kind: "member-documents",
          id: "read",
          comesBack: "server",
          lastOpenedAt: daysAgo(2),
        }),
      ];

      await expect(bed.removals.freeUpGroups()).resolves.toEqual([
        { id: "backups", bytes: 10, count: 1 },
        { id: "caches", bytes: 5, count: 1 },
        { id: "member-documents", bytes: 10, count: 1 },
      ]);
      bed
        .kind("backups")
        .items.push(storedItem({ kind: "backups", id: "b3", writtenAt: 3 }));
      await expect(
        bed.removals.freeUp(["backups", "member-documents"]),
      ).resolves.toEqual({ bytes: 20, count: 2 });

      expect(bed.kind("backups").ids()).toEqual(["b2", "b3"]);
      expect(bed.kind("member-documents").ids()).toEqual(["read"]);
      expect(bed.kind("caches").ids()).toEqual(["c"]);
      await expect(bed.removals.clearCaches()).resolves.toEqual({
        bytes: 5,
        count: 1,
      });
    });
  });

  it("frees no backup nobody was offered since the app started", async () => {
    bed.kind("backups").items = [1, 2].map((at) =>
      storedItem({ kind: "backups", id: `b${String(at)}`, writtenAt: at }),
    );

    await expect(bed.removals.freeUp(["backups"])).resolves.toEqual({
      bytes: 0,
      count: 0,
    });
  });

  describe("the limit", () => {
    beforeEach(() => {
      reach("reachable");
      bed.kind("caches").items = [
        storedItem({
          kind: "caches",
          id: "cache",
          bytes: 40,
          comesBack: "rebuilt",
          lastOpenedAt: 5,
        }),
      ];
      bed.kind("member-documents").items = [
        storedItem({
          kind: "member-documents",
          id: "older",
          bytes: 40,
          comesBack: "server",
          organisationId: ORG,
          lastOpenedAt: 1,
        }),
        storedItem({
          kind: "member-documents",
          id: "newer",
          bytes: 40,
          comesBack: "server",
          organisationId: ORG,
          lastOpenedAt: 9,
        }),
      ];
      bed.kind("run-code").items = [copy("only-here", 400, { bytes: 400 })];
      bed.kind("ignored-files").items = [
        storedItem({
          kind: "ignored-files",
          id: OTHER_TASK,
          bytes: 100,
          comesBack: "rebuilt",
        }),
      ];
    });

    it("makes room with what comes back, unused longest first, and never with the rest", async () => {
      await bed.removals.change({
        type: "device",
        settings: { maxBytes: 550 },
      });
      await bed.upkeep.run();

      expect(bed.kind("member-documents").ids()).toEqual(["newer"]);
      expect(bed.kind("caches").ids()).toEqual([]);
      expect(bed.kind("run-code").ids()).toEqual(["only-here"]);
      expect(bed.kind("ignored-files").ids()).toEqual([OTHER_TASK]);
      await expect(bed.storage.keepsMore()).resolves.toBe(true);
    });

    it("leaves what its module says is kept", async () => {
      bed.kind("member-documents").items = bed
        .kind("member-documents")
        .items.map((item) =>
          item.id === "older"
            ? { ...item, isKept: true, leavesAt: null }
            : item,
        );
      await bed.removals.change({
        type: "device",
        settings: { maxBytes: 550 },
      });
      await bed.upkeep.run();

      expect(bed.kind("member-documents").ids()).toEqual(["older"]);
    });

    it("is not stuck while something can leave, once raised, or when it stops", async () => {
      const limit = (settings: {
        maxBytes?: number;
        atLimit?: "make-room" | "stop";
      }) => bed.removals.change({ type: "device", settings });
      await limit({ maxBytes: 550 });
      await bed.upkeep.run();
      await expect(isLimitStuck()).resolves.toBe(false);

      await limit({ maxBytes: 100 });
      await bed.upkeep.run();
      await expect(isLimitStuck()).resolves.toBe(true);
      await limit({ atLimit: "stop" });
      await expect(isLimitStuck()).resolves.toBe(false);
      await limit({ atLimit: "make-room", maxBytes: 5_000 });
      await expect(isLimitStuck()).resolves.toBe(false);

      await limit({ maxBytes: 100 });
      await bed.upkeep.run();
      bed.kind("caches").items = [
        storedItem({ kind: "caches", id: "new", comesBack: "rebuilt" }),
      ];
      bed.kind("caches").beforeRemoval = () =>
        Promise.reject(new Error("the disk is busy"));
      await bed.upkeep.run();
      await expect(isLimitStuck()).resolves.toBe(false);
    });

    it("removes nothing when it stops instead, and says to keep no more", async () => {
      await bed.removals.change({
        type: "device",
        settings: { maxBytes: 550, atLimit: "stop" },
      });
      await bed.upkeep.run();

      expect(bed.kind("member-documents").ids()).toEqual(["older", "newer"]);
      await expect(bed.storage.keepsMore()).resolves.toBe(false);
    });

    it.each(["unreachable", "unchecked"] as const)(
      "leaves the documents of a server that is %s, and says it is stuck",
      async (link) => {
        reach(link);
        await bed.removals.change({
          type: "device",
          settings: { maxBytes: 550 },
        });
        await bed.upkeep.run();

        expect(bed.kind("member-documents").ids()).toEqual(["older", "newer"]);
        expect(bed.kind("caches").ids()).toEqual([]);
        await expect(isLimitStuck()).resolves.toBe(true);
      },
    );

    it.each([
      ["the limit stops instead", { atLimit: "stop" }],
      ["the limit is raised", { maxBytes: 600 }],
      ["the limit is taken away", { maxBytes: null }],
    ] as const)("removes no more once %s", async (_, settings) => {
      await bed.removals.change({
        type: "device",
        settings: { maxBytes: 450 },
      });
      const documents = bed.kind("member-documents");
      documents.afterRemovalOf = () =>
        bed.removals.change({ type: "device", settings });
      await bed.upkeep.run();

      expect(documents.ids()).toEqual(["newer"]);
      expect(bed.kind("caches").ids()).toEqual(["cache"]);
    });

    it("removes no more once the server cannot be reached", async () => {
      await bed.removals.change({
        type: "device",
        settings: { maxBytes: 450 },
      });
      const documents = bed.kind("member-documents");
      documents.afterRemovalOf = () => {
        reach("unreachable");
        return Promise.resolve();
      };
      await bed.upkeep.run();

      expect(documents.ids()).toEqual(["newer"]);
    });
  });

  describe("the user's own rules", () => {
    const RULE = {
      id: null,
      pattern: "node_modules",
      scope: "all",
      action: { type: "remove", unusedDays: 7 },
    } as const;

    beforeEach(() => {
      bed.tasks.tasks = [
        {
          taskId: TASK,
          taskTitle: "Old",
          organisationId: null,
          isInUse: false,
          lastUsedAt: daysAgo(8),
        },
        {
          taskId: OTHER_TASK,
          taskTitle: "New",
          organisationId: ORG,
          isInUse: false,
          lastUsedAt: daysAgo(5),
        },
      ];
      for (const id of [TASK, OTHER_TASK]) {
        bed.tasks.ignored.set(id, [
          { path: "web/node_modules", bytes: 30 },
          { path: ".env", bytes: 1 },
        ]);
      }
    });

    it("previews what matches, and when each leaves", async () => {
      bed.tasks.on.add(OTHER_TASK);

      const [preview] = await bed.removals.previewCustomRules([RULE]);
      expect(preview).toEqual({
        pattern: RULE.pattern,
        scope: RULE.scope,
        bytes: 60,
        count: 2,
        notIgnored: 0,
        matches: [
          {
            path: "web/node_modules",
            bytes: 30,
            taskId: TASK,
            taskTitle: "Old",
            isInUse: false,
            leavesAt: daysAgo(1),
          },
          {
            path: "web/node_modules",
            bytes: 30,
            taskId: OTHER_TASK,
            taskTitle: "New",
            isInUse: true,
            leavesAt: null,
          },
        ],
      });
      await expect(
        bed.removals.previewCustomRules([RULE, { ...RULE, pattern: "**" }]),
      ).rejects.toMatchObject({ code: "DEVICE_STORAGE.PATTERN_REFUSED" });
    });

    it("previews several rules in one look at each worktree", async () => {
      const listed = vi.spyOn(bed.tasks, "worktrees");
      const looks = bed.tasks.looked.length;

      await expect(
        bed.removals.previewCustomRules([
          RULE,
          { ...RULE, pattern: ".env" },
          { ...RULE, scope: ORG },
          { ...RULE, pattern: "dist" },
        ]),
      ).resolves.toMatchObject([
        { pattern: "node_modules", scope: "all", bytes: 60, count: 2 },
        { pattern: ".env", scope: "all", bytes: 2, count: 2 },
        { pattern: "node_modules", scope: ORG, bytes: 30, count: 1 },
        { pattern: "dist", scope: "all", bytes: 0, count: 0, matches: [] },
      ]);
      expect(listed).toHaveBeenCalledTimes(1);
      expect(bed.tasks.looked).toHaveLength(looks + 2);
    });

    it("gives no date to the files of a worktree that is pinned", async () => {
      await bed.removals.change({
        type: "pin",
        items: [{ kind: "ignored-files", id: TASK }],
      });

      const [preview] = await bed.removals.previewCustomRules([RULE]);
      expect(
        preview?.matches.find(({ taskId }) => taskId === TASK)?.leavesAt,
      ).toBeNull();
    });

    it.each([
      "web/node_modules",
      "Web/Node_Modules",
      "web",
      "web/node_modules/a",
    ])("leaves the path the user keeps, by its pin on %s", async (pinned) => {
      await bed.removals.change({
        type: "pin",
        items: [{ kind: "ignored-files", id: `${TASK}:${pinned}` }],
      });
      const [preview] = await bed.removals.previewCustomRules([RULE]);
      await bed.removals.change({ type: "save-rule", rule: RULE });

      expect(
        preview?.matches.find(({ taskId }) => taskId === TASK)?.leavesAt ??
          null,
      ).toBeNull();
      await expect(bed.removals.freeUpGroups()).resolves.toMatchObject([
        { id: "custom-rules", count: 1 },
      ]);
      await bed.removals.freeUp(["custom-rules"]);
      await bed.upkeep.run();
      expect(pathsOf(TASK)).toEqual(["web/node_modules", ".env"]);
      expect(pathsOf(OTHER_TASK)).toEqual([".env"]);
    });

    it("never hastens a rule at the limit, which stays exceeded and says so", async () => {
      bed.kind("caches").items = [
        storedItem({
          kind: "caches",
          id: "cache",
          bytes: 100,
          comesBack: "rebuilt",
        }),
      ];
      bed.kind("backups").items = [
        storedItem({ kind: "backups", id: "b", bytes: 60, writtenAt: 1 }),
      ];
      await bed.removals.change({ type: "save-rule", rule: RULE });
      await bed.removals.change({ type: "device", settings: { maxBytes: 50 } });
      await bed.upkeep.run();

      expect(bed.kind("caches").ids()).toEqual([]);
      expect(pathsOf(TASK)).toEqual([".env"]);
      expect(pathsOf(OTHER_TASK)).toEqual(["web/node_modules", ".env"]);
      await expect(isLimitStuck()).resolves.toBe(true);

      bed.clock.advance(2 * DAY);
      await bed.upkeep.run();
      expect(pathsOf(OTHER_TASK)).toEqual([".env"]);
    });

    it("removes the matches once unused long enough, and nothing else", async () => {
      await bed.removals.change({ type: "save-rule", rule: RULE });
      await bed.upkeep.run();
      expect(pathsOf(TASK)).toEqual([".env"]);
      expect(pathsOf(OTHER_TASK)).toEqual(["web/node_modules", ".env"]);

      bed.clock.advance(2 * DAY);
      bed.tasks.on.add(OTHER_TASK);
      await bed.upkeep.run();
      expect(pathsOf(OTHER_TASK)).toHaveLength(2);
      bed.tasks.on.clear();
      await bed.upkeep.run();
      expect(pathsOf(OTHER_TASK)).toEqual([".env"]);
    });

    it.each([
      [
        "the task is turned on",
        () => {
          bed.tasks.on.add(TASK);
          return Promise.resolve();
        },
      ],
      [
        "the task is used again",
        () => {
          bed.tasks.tasks = bed.tasks.tasks.map((task) => ({
            ...task,
            lastUsedAt: daysAgo(0),
          }));
          return Promise.resolve();
        },
      ],
      [
        "the rule is removed",
        async () => {
          const rules = (await bed.storage.choices())?.customRules ?? [];
          await bed.removals.change({
            type: "remove-rule",
            id: rules[0]?.id ?? "",
          });
        },
      ],
      [
        "the worktree is pinned",
        async () => {
          await bed.removals.change({
            type: "pin",
            items: [{ kind: "ignored-files", id: TASK }],
          });
        },
      ],
      [
        "the path is pinned",
        async () => {
          await bed.removals.change({
            type: "pin",
            items: [{ kind: "ignored-files", id: `${TASK}:web/node_modules` }],
          });
        },
      ],
      [
        "an archive begins to read the worktree",
        () => {
          holdWorktreeOf(TASK);
          return Promise.resolve();
        },
      ],
    ])("stops when %s as it removes", async (_, meanwhile) => {
      bed.tasks.beforeRemoval = async () => {
        bed.tasks.beforeRemoval = null;
        await meanwhile();
      };
      await bed.removals.change({ type: "save-rule", rule: RULE });
      await bed.upkeep.run();

      expect(pathsOf(TASK)).toEqual(["web/node_modules", ".env"]);
    });

    it("counts and frees nothing of a worktree an archive or a restore reads", async () => {
      await bed.removals.change({ type: "save-rule", rule: RULE });
      holdWorktreeOf(TASK);

      await expect(bed.removals.freeUpGroups()).resolves.toMatchObject([
        { id: "custom-rules", count: 1 },
      ]);
      await bed.removals.freeUp(["custom-rules"]);

      expect(pathsOf(TASK)).toEqual(["web/node_modules", ".env"]);
      expect(pathsOf(OTHER_TASK)).toEqual([".env"]);
    });

    it("frees now what the rules match, whatever the days, never in a task that is on", async () => {
      bed.tasks.tasks = bed.tasks.tasks.map((task) => ({
        ...task,
        lastUsedAt: daysAgo(0),
      }));
      bed.tasks.on.add(OTHER_TASK);
      await bed.removals.change({ type: "save-rule", rule: RULE });

      await expect(bed.removals.freeUpGroups()).resolves.toEqual([
        { id: "custom-rules", bytes: 30, count: 1 },
      ]);
      await expect(bed.removals.freeUp(["custom-rules"])).resolves.toEqual({
        bytes: 30,
        count: 1,
      });
      expect(pathsOf(OTHER_TASK)).toHaveLength(2);
    });

    it("holds back a document by its name, unless the organisation requires them", async () => {
      const path = "notes/draft.private.md";
      await bed.removals.change({
        type: "save-rule",
        rule: {
          id: null,
          pattern: "*.private.md",
          scope: ORG,
          action: { type: "never-send" },
        },
      });

      await expect(
        bed.storage.sendsDocuments({ orgId: ORG, paths: [path] }),
      ).resolves.toEqual(new Set([path]));
      await expect(
        bed.storage.sendsDocuments({ orgId: null, paths: [path] }),
      ).resolves.toEqual(new Set());
    });
  });

  it("never removes what a law protects, whatever happens in between", async () => {
    const ids = ["a", "b", "c", "d"];
    const id = fc.constantFrom(...ids);
    const task = fc.constantFrom(TASK, OTHER_TASK);
    const days = fc.constantFrom(30, 90, null);
    const scope = fc.constantFrom("default", ORG, "personal");
    const action = fc.oneof(
      {
        weight: 2,
        arbitrary: fc.record({ do: fc.constant("rule"), days, scope } as const),
      },
      {
        weight: 5,
        arbitrary: fc.record({
          do: fc.constant("pass"),
          days: fc.constantFrom(1, 6, 7),
        } as const),
      },
      {
        weight: 5,
        arbitrary: fc.record({ do: fc.constant("upkeep") } as const),
      },
      {
        weight: 1,
        arbitrary: fc.record({
          do: fc.constantFrom("undo", "restart"),
        } as const),
      },
      {
        weight: 2,
        arbitrary: fc.record({
          do: fc.constantFrom("on", "off"),
          task,
        } as const),
      },
      {
        weight: 2,
        arbitrary: fc.record({
          do: fc.constantFrom("pin", "unpin", "wait", "sent"),
          id,
        } as const),
      },
    );
    let removed = 0;
    await fc.assert(
      fc.asyncProperty(
        fc.array(action, { minLength: 6, maxLength: 16 }),
        async (actions) => {
          await bed.removals.change({ type: "reset", scope: "default" });
          await bed.removals.change({ type: "reset", scope: ORG });
          await bed.removals.change({ type: "reset", scope: "personal" });
          await bed.removals.change({
            type: "unpin",
            items: ids.map((one) => ({ kind: "run-code", id: one })),
          });
          bed.tasks.on.clear();
          const kind = bed.kind("run-code");
          const broken: string[] = [];
          const shownSince = new Map<string, number>();
          const beforeRemoval = async (gone: readonly string[]) => {
            const choices = await bed.storage.choices();
            const now = bed.clock.now().getTime();
            for (const one of gone) {
              removed += 1;
              const item = kind.items.find((held) => held.id === one);
              const place = item?.isPersonal === true ? "personal" : null;
              const kept =
                choices &&
                bed.storage.keepIn(
                  choices,
                  place ?? item?.organisationId ?? "default",
                )["run-code"];
              const laws = {
                "in use": bed.tasks.on.has(item?.taskId ?? ""),
                waiting: item?.isWaiting === true,
                pinned: choices?.pinned.some((pin) => pin.id === one) !== false,
                "no rule": typeof kept !== "number",
                "too young":
                  (item?.archivedAt ?? now) + (kept ?? 0) * DAY > now,
                "not shown 7 days":
                  now - (shownSince.get(one) ?? now) < 7 * DAY,
              };
              broken.push(
                ...Object.entries(laws).flatMap(([law, isBroken]) =>
                  isBroken ? [`${one}: ${law}`] : [],
                ),
              );
            }
          };
          const copies = ids.map((one, index) =>
            copy(one, [100, 40, 28, 85][index] ?? 0, {
              taskId: index % 2 === 0 ? TASK : OTHER_TASK,
              organisationId: index < 2 ? ORG : null,
              isPersonal: index === 2,
            }),
          );
          Object.assign(kind, { items: copies, beforeRemoval });
          const look = async () => {
            const { items } = await bed.module.get(StoredItemsService).page({
              kinds: ["run-code"],
              scope: "default",
              where: null,
              search: "",
              searchKinds: [],
              sort: "size",
              groupBy: "none",
              cursor: null,
              limit: 50,
            });
            for (const item of items) {
              if (item.leavesAt === null) {
                shownSince.delete(item.id);
              } else if (!shownSince.has(item.id)) {
                shownSince.set(item.id, bed.clock.now().getTime());
              }
            }
          };
          await bed.removals.change(keepRunCode(30));
          await look();
          for (const step of actions) {
            switch (step.do) {
              case "rule":
                await bed.removals.change(keepRunCode(step.days, step.scope));
                break;
              case "pass":
                bed.clock.advance(step.days * DAY);
                break;
              case "upkeep":
                await bed.upkeep.run();
                break;
              case "restart":
                await restart();
                break;
              case "undo": {
                const [waiting] = await bed.removals.pending();
                if (waiting !== undefined) {
                  await bed.removals.undo(waiting.id);
                }
                break;
              }
              case "on":
                bed.tasks.on.add(step.task);
                break;
              case "off":
                bed.tasks.on.delete(step.task);
                break;
              case "pin":
              case "unpin":
                await bed.removals.change({
                  type: step.do,
                  items: [{ kind: "run-code", id: step.id }],
                });
                break;
              case "wait":
              case "sent":
                kind.items = kind.items.map((item) =>
                  item.id === step.id
                    ? { ...item, isWaiting: step.do === "wait" }
                    : item,
                );
            }
            await look();
          }
          expect(broken).toEqual([]);
        },
      ),
      { numRuns: 150 },
    );
    expect(removed).toBeGreaterThan(20);
  });
});
