import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { CommandBus, QueryBus } from "@nestjs/cqrs";
import { ChangeStorageChoicesCommand } from "@repo/core/modules/device-storage/commands/change-storage-choices/change-storage-choices.command";
import { MeasureStorageCommand } from "@repo/core/modules/device-storage/commands/measure-storage/measure-storage.command";
import {
  type ListedItem,
  listedItem,
} from "@repo/core/modules/device-storage/device-storage.service";
import type { ItemsAsked } from "@repo/core/modules/device-storage/domain/device-storage/device-storage.types";
import type {
  NewCustomRule,
  StorageChoicesChange,
} from "@repo/core/modules/device-storage/domain/storage-choices/storage-choices.types";
import { GetStorageOverviewQuery } from "@repo/core/modules/device-storage/queries/get-storage-overview/get-storage-overview.query";
import { ListFreeUpGroupsQuery } from "@repo/core/modules/device-storage/queries/list-free-up-groups/list-free-up-groups.query";
import { ListStoredItemsQuery } from "@repo/core/modules/device-storage/queries/list-stored-items/list-stored-items.query";
import { PreviewCustomRulesQuery } from "@repo/core/modules/device-storage/queries/preview-custom-rules/preview-custom-rules.query";
import { StorageChangesService } from "@repo/core/modules/device-storage/services/storage-changes/storage-changes.service";
import { StorageOverviewService } from "@repo/core/modules/device-storage/services/storage-overview/storage-overview.service";
import {
  bootDeviceStorage,
  STORAGE_DAY_MS,
  type StorageBed,
  storedItem,
} from "@repo/core/test-utils/device-storage-testing";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const LONG_AGO_MS = 3_600_000;

const ASKED: ItemsAsked = {
  kinds: [],
  scope: "default",
  where: null,
  search: "",
  sort: "size",
  searchKinds: [],
  groupBy: "none",
  cursor: null,
  limit: 10,
};

const MODULES = { path: "node_modules", bytes: 7 };

function rule(unusedDays: 7 | 30): Omit<NewCustomRule, "id"> {
  return {
    pattern: "node_modules",
    scope: "all",
    action: { type: "remove", unusedDays },
  };
}

describe("StorageOverviewService", () => {
  let directory: string;
  let bed: StorageBed;
  const listed = vi.fn<() => Promise<ListedItem[]>>();

  async function preview(unusedDays: 7 | 30) {
    const [first] = await bed.module
      .get(QueryBus)
      .execute(new PreviewCustomRulesQuery({ rules: [rule(unusedDays)] }));
    return first;
  }

  function changesSince(part: "overview" | "items", version = 0): number {
    return bed.module.get(StorageChangesService).versionOf(part) - version;
  }

  function overview() {
    return bed.module.get(QueryBus).execute(new GetStorageOverviewQuery());
  }

  function measure(): Promise<void> {
    return bed.module.get(CommandBus).execute(new MeasureStorageCommand());
  }

  async function measured(): Promise<void> {
    await measure();
    await expect.poll(async () => (await overview()).isMeasuring).toBe(false);
  }

  function items(changes: Partial<ItemsAsked> = {}) {
    return bed.module
      .get(QueryBus)
      .execute(new ListStoredItemsQuery({ ...ASKED, ...changes }));
  }

  async function readThePage(): Promise<void> {
    await overview();
    await bed.module.get(QueryBus).execute(new ListFreeUpGroupsQuery());
    await preview(7);
    await items();
  }

  beforeEach(async () => {
    directory = await mkdtemp(join(tmpdir(), "verdikt-overview-"));
    bed = await bootDeviceStorage(directory);
    listed.mockReset();
    listed.mockResolvedValue([
      listedItem({ id: "modules", ...MODULES, name: MODULES.path }),
    ]);
    bed.storage.registerListed({
      name: "ignored-files",
      isSlow: true,
      items: listed,
      remove: null,
    });
    bed.tasks.tasks = [
      {
        taskId: "task-1",
        taskTitle: "Invoices",
        organisationId: null,
        lastUsedAt: bed.clock.now().getTime(),
        isInUse: false,
      },
    ];
    bed.tasks.ignored.set("task-1", [MODULES]);
    await bed.module.get(CommandBus).execute(
      new ChangeStorageChoicesCommand({
        change: { type: "save-rule", rule: { id: null, ...rule(7) } },
      }),
    );
  });

  afterEach(async () => {
    await bed.module.close();
    await rm(directory, { recursive: true, force: true });
  });

  it("never walks the disk again because a page left open reads what it shows", async () => {
    await measured();
    await readThePage();
    const told = [changesSince("overview"), changesSince("items")];
    const walks = listed.mock.calls.length;
    const looks = bed.tasks.looked.length;

    for (let round = 0; round < 3; round += 1) {
      bed.clock.advance(LONG_AGO_MS);
      await readThePage();
    }

    expect(listed).toHaveBeenCalledTimes(walks);
    expect(bed.tasks.looked).toHaveLength(looks);
    expect([changesSince("overview"), changesSince("items")]).toEqual(told);
    expect((await overview()).isMeasuring).toBe(false);
  });

  it("says of an ignored file when its task was last used", async () => {
    const usedAt = bed.clock.now().getTime() - 8 * STORAGE_DAY_MS;
    bed.tasks.tasks = bed.tasks.tasks.map((task) => ({
      ...task,
      lastUsedAt: usedAt,
    }));
    listed.mockResolvedValue([
      listedItem({
        id: "modules",
        ...MODULES,
        name: MODULES.path,
        taskId: "task-1",
        writtenAt: bed.clock.now().getTime(),
      }),
    ]);
    await measured();

    const page = await items({ kinds: ["ignored-files"] });

    expect(page.items).toMatchObject([{ id: "modules", lastUsedAt: usedAt }]);
  });

  it("measures once however many pages ask, and not again while the sizes are fresh", async () => {
    await Promise.all([measure(), measure()]);
    await measured();
    expect(listed).toHaveBeenCalledTimes(1);

    await measured();
    expect(listed).toHaveBeenCalledTimes(1);

    bed.clock.advance(LONG_AGO_MS);
    await measured();
    expect(listed).toHaveBeenCalledTimes(2);
  });

  it("measures everything for a page that opens while the upkeep measures the quick kinds", async () => {
    const logs = bed.kind("logs");
    await measured();
    listed.mockClear();
    bed.clock.advance(LONG_AGO_MS);
    const quick = Promise.withResolvers<null>();
    vi.spyOn(logs, "measure").mockImplementationOnce(async () => {
      await quick.promise;
      return { bytes: 1, count: 1, byScope: [] };
    });
    await change({
      type: "device",
      settings: { maxBytes: 1000, atLimit: "make-room" },
    });
    const sizes = bed.module.get(StorageOverviewService);
    const upkeep = sizes.measureShort(() => Promise.resolve(false));

    const page = sizes.measured();
    quick.resolve(null);
    await Promise.all([upkeep, page]);

    expect(listed).toHaveBeenCalledTimes(1);
  });

  it("looks for what a rule matches after the first measure, never beside it", async () => {
    const quick = Promise.withResolvers<null>();
    vi.spyOn(bed.kind("logs"), "measure").mockImplementation(async () => {
      await quick.promise;
      return { bytes: 1, count: 1, byScope: [] };
    });

    await measure();
    const groups = bed.module
      .get(QueryBus)
      .execute(new ListFreeUpGroupsQuery());
    const matches = preview(7);
    quick.resolve(null);

    await expect(matches).resolves.toMatchObject({ count: 1 });
    await groups;
    expect(listed).toHaveBeenCalledTimes(1);
    expect(bed.tasks.looked).toHaveLength(1);
  });

  it("offers no more what a rule removed, before anything is measured again", async () => {
    await measured();
    await readThePage();
    const walk = Promise.withResolvers<ListedItem[]>();
    listed.mockReturnValueOnce(walk.promise);
    bed.clock.advance(LONG_AGO_MS);
    await measure();
    await expect.poll(() => listed.mock.calls.length).toBe(2);

    await bed.removals.freeUp(["custom-rules"]);

    await expect(preview(7)).resolves.toMatchObject({ count: 0 });
    listed.mockResolvedValue([]);
    walk.resolve([
      listedItem({ id: "modules", ...MODULES, name: MODULES.path }),
    ]);
    await expect.poll(async () => (await overview()).isMeasuring).toBe(false);
    const ignored = (await overview()).kinds.find(
      ({ kind }) => kind === "ignored-files",
    );
    expect(ignored?.size?.bytes).toBe(0);
  });

  it("shows the quick kinds while the disk is still walked", async () => {
    const walked = Promise.withResolvers<ListedItem[]>();
    listed.mockReturnValue(walked.promise);
    bed.kind("logs").items = [storedItem({ kind: "logs", id: "today" })];

    await measure();

    await expect
      .poll(async () => (await overview()).totalBytes)
      .toBeGreaterThan(0);
    const partial = await overview();
    expect(partial.isMeasuring).toBe(true);
    expect(
      partial.kinds.find(({ kind }) => kind === "ignored-files")?.size,
    ).toBeNull();
    walked.resolve([]);
    await expect.poll(async () => (await overview()).isMeasuring).toBe(false);
  });

  it("tells a few changes a measure, and a single one of the items", async () => {
    const sizes = changesSince("overview");
    const listings = changesSince("items");
    for (const kind of ["logs", "backups", "costs", "worktrees"] as const) {
      bed.kind(kind);
    }

    await measured();

    expect(changesSince("overview", sizes)).toBeLessThanOrEqual(5);
    expect(changesSince("items", listings)).toBe(1);
  });

  it("looks for the files of a rule once, whatever the days asked", async () => {
    await measured();
    const usedAt = bed.clock.now().getTime();

    const week = await preview(7);
    const month = await preview(30);

    expect(bed.tasks.looked).toHaveLength(1);
    expect(week?.matches[0]?.leavesAt).toBe(usedAt + 7 * STORAGE_DAY_MS);
    expect(month?.matches[0]?.leavesAt).toBe(usedAt + 30 * STORAGE_DAY_MS);
  });

  it("sorts, groups and searches one listing, and reads again what changed", async () => {
    const logs = bed.kind("logs");
    logs.items = [
      storedItem({ kind: "logs", id: "b", bytes: 1 }),
      storedItem({ kind: "logs", id: "a", bytes: 9 }),
    ];
    await measured();
    const list = vi.spyOn(logs, "list");
    const ids = (page: Awaited<ReturnType<typeof items>>) =>
      page.items.flatMap(({ kind, id }) => (kind === "logs" ? [id] : []));

    expect(ids(await items())).toEqual(["a", "b"]);
    expect(ids(await items({ sort: "name" }))).toEqual(["a", "b"]);
    await items({ groupBy: "kind" });
    expect(ids(await items({ search: "b" }))).toEqual(["b"]);
    expect(list).toHaveBeenCalledTimes(1);

    logs.items = logs.items.filter(({ id }) => id !== "a");
    bed.module.get(StorageChangesService).changed("items");

    expect(ids(await items())).toEqual(["b"]);
  });

  function change(asked: StorageChoicesChange): Promise<void> {
    return bed.module
      .get(CommandBus)
      .execute(new ChangeStorageChoicesCommand({ change: asked }));
  }

  it("lists in its upkeep only the kinds a rule may take from", async () => {
    const code = vi.spyOn(bed.kind("run-code"), "list");
    const backups = vi.spyOn(bed.kind("backups"), "list");

    await bed.upkeep.run();
    expect(code).not.toHaveBeenCalled();
    expect(backups).toHaveBeenCalled();

    await change({
      type: "choose",
      scope: "personal",
      keep: { "run-code": 30 },
      send: {},
    });
    code.mockClear();
    await bed.upkeep.run();
    expect(code).toHaveBeenCalled();
  });

  it("notices within the hour that something made room on a device stopped at its limit", async () => {
    const storage = bed.storage;
    await change({
      type: "device",
      settings: { maxBytes: 5, atLimit: "stop" },
    });
    await measured();
    await expect(storage.keepsMore()).resolves.toBe(false);

    listed.mockResolvedValue([]);
    bed.clock.advance(LONG_AGO_MS);
    await bed.upkeep.run();
    await expect(storage.keepsMore()).resolves.toBe(true);

    listed.mockClear();
    bed.clock.advance(LONG_AGO_MS);
    await bed.upkeep.run();
    expect(listed).not.toHaveBeenCalled();
  });

  it("walks the disk for a limit only when it may be close, or once the last walk is old", async () => {
    const costs = bed.kind("costs");
    const caches = bed.kind("caches");
    caches.items = [
      storedItem({
        kind: "caches",
        id: "pages",
        bytes: 20,
        comesBack: "rebuilt",
      }),
    ];
    await change({
      type: "device",
      settings: { maxBytes: 1000, atLimit: "make-room" },
    });
    await measured();
    listed.mockClear();
    const table = vi.spyOn(costs, "measure");

    bed.clock.advance(LONG_AGO_MS);
    await bed.upkeep.run();
    expect(listed).not.toHaveBeenCalled();
    expect(table).not.toHaveBeenCalled();

    bed.clock.advance(6 * LONG_AGO_MS);
    await bed.upkeep.run();
    expect(listed).toHaveBeenCalledTimes(1);

    await change({ type: "device", settings: { maxBytes: 28 } });
    bed.clock.advance(LONG_AGO_MS);
    listed.mockClear();
    listed.mockResolvedValue([
      listedItem({ id: "modules", bytes: 15, name: MODULES.path }),
    ]);
    await bed.upkeep.run();
    expect(listed).toHaveBeenCalled();
    expect(caches.items).toEqual([]);
  });
});
