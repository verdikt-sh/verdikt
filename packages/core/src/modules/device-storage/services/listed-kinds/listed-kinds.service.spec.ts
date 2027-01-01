import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { CqrsModule } from "@nestjs/cqrs";
import type { TestingModule } from "@nestjs/testing";
import { CoreDeviceStorageModule } from "@repo/core/modules/device-storage/device-storage.module";
import {
  DeviceStorageService,
  type ListedItem,
  listedItem,
  type RemoveOne,
  type StoredTask,
} from "@repo/core/modules/device-storage/device-storage.service";
import { StorageOverviewService } from "@repo/core/modules/device-storage/services/storage-overview/storage-overview.service";
import { CorePreferenceModule } from "@repo/core/modules/preference/preference.module";
import { CoreProcessModule } from "@repo/core/modules/process/process.module";
import {
  type CoreTestingModule,
  createCoreTestingModule,
} from "@repo/core/test-utils/core-testing";
import { databaseInFile } from "@repo/core/test-utils/database-under-test";
import {
  deviceKindOf,
  FakeTaskStorage,
  removeFrom,
} from "@repo/core/test-utils/device-storage-testing";
import { soloServerModules } from "@repo/core/test-utils/server-testing";
import { sqliteMigrations } from "@repo/db/sqlite/sqlite.migrations";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const ORG = "org-1";

const MINUTE_MS = 60_000;

function task(id: string, facts: Partial<StoredTask> = {}): StoredTask {
  return {
    id,
    title: `Title of ${id}`,
    repository: "platform",
    organisationId: null,
    isPersonal: true,
    archivedAt: null,
    ...facts,
  };
}

function ofTask(taskId: string, item: { id: string; bytes: number }) {
  return listedItem({ ...item, name: item.id, taskId });
}

const freely = () => Promise.resolve(true);

describe("ListedKindsService", () => {
  const opened: TestingModule[] = [];
  let directory: string;
  let module: TestingModule;
  let clock: CoreTestingModule["clock"];
  let storage: DeviceStorageService;
  let tasks: FakeTaskStorage;
  let items: ListedItem[];
  const list = vi.fn<() => Promise<ListedItem[]>>();
  const remove = vi.fn<RemoveOne>();

  async function boot(): Promise<void> {
    ({ module, clock } = await createCoreTestingModule({
      dialect: databaseInFile(join(directory, "app.db")),
      migrations: sqliteMigrations,
      env: { VERDIKT_HOST_ADAPTERS: "fake" },
      imports: [
        CqrsModule.forRoot(),
        CoreProcessModule.forRoot({ watchdogArgs: [] }),
        ...soloServerModules(),
        CorePreferenceModule,
        CoreDeviceStorageModule,
      ],
    }));
    opened.push(module);
    storage = module.get(DeviceStorageService);
    storage.tasksWith(tasks);
    await module.init();
  }

  function register(isSlow: boolean): void {
    storage.registerListed({
      name: "ignored-files",
      isSlow,
      items: list,
      remove: () => Promise.resolve(remove),
    });
  }

  function kind() {
    return deviceKindOf(module, "ignored-files");
  }

  async function overview() {
    const { kinds } = await module
      .get(StorageOverviewService, { strict: false })
      .overview();
    return kinds.find((one) => one.kind === "ignored-files");
  }

  beforeEach(async () => {
    directory = await mkdtemp(join(tmpdir(), "verdikt-listed-"));
    tasks = new FakeTaskStorage();
    for (const one of [
      task("personal"),
      task("shared", { organisationId: ORG, isPersonal: false }),
    ]) {
      tasks.known.set(one.id, one);
    }
    items = [
      ofTask("personal", { id: "a", bytes: 10 }),
      ofTask("shared", { id: "b", bytes: 20 }),
      ofTask("gone", { id: "c", bytes: 5 }),
    ];
    list.mockReset();
    list.mockImplementation(() => Promise.resolve(items));
    remove.mockReset();
    remove.mockImplementation((asked) => {
      items = items.filter(({ id }) => id !== asked.id);
      return Promise.resolve(true);
    });
    await boot();
  });

  afterEach(async () => {
    await Promise.all(opened.splice(0).map((one) => one.close()));
    await rm(directory, { recursive: true, force: true });
  });

  it("names the task of each item, and sizes each scope, an unknown task in none", async () => {
    register(false);

    await expect(kind().list()).resolves.toMatchObject([
      { id: "a", taskTitle: "Title of personal", isPersonal: true },
      { id: "b", organisationId: ORG, isPersonal: false },
      { id: "c", taskTitle: null, isPersonal: false },
    ]);
    await expect(kind().measure()).resolves.toEqual({
      bytes: 35,
      count: 3,
      byScope: [
        { scope: "personal", bytes: 10, count: 1 },
        { scope: ORG, bytes: 20, count: 1 },
      ],
    });
  });

  it("shows the last list and sizes at once after a restart, while a slow walk is still going", async () => {
    register(true);
    await module.get(StorageOverviewService, { strict: false }).measure();
    await module.close();
    opened.splice(0);

    await boot();
    list.mockReturnValue(Promise.withResolvers<ListedItem[]>().promise);
    register(true);
    clock.advance(2 * MINUTE_MS);

    await expect(overview()).resolves.toMatchObject({ size: { bytes: 35 } });
    await expect(kind().list()).resolves.toHaveLength(3);
  });

  it("walks once for every reader at the same time, and again only when asked to refresh a list a minute old", async () => {
    register(true);
    await Promise.all([kind().list(), kind().list(), kind().measure()]);
    expect(list).toHaveBeenCalledOnce();

    await kind().list();
    expect(list).toHaveBeenCalledOnce();

    clock.advance(2 * MINUTE_MS);
    await kind().list();
    expect(list).toHaveBeenCalledOnce();
    await kind().list({ refreshesBehind: true });
    await vi.waitFor(() => {
      expect(list).toHaveBeenCalledTimes(2);
    });
  });

  it("keeps the last list when a walk fails, and says so", async () => {
    register(true);
    await kind().list();
    clock.advance(2 * MINUTE_MS);
    list.mockRejectedValue(new Error("the disk is away"));

    await expect(kind().list({ refreshesBehind: true })).resolves.toHaveLength(
      3,
    );
    await vi.waitFor(() => {
      expect(list).toHaveBeenCalledTimes(2);
    });
    await expect(kind().list()).resolves.toHaveLength(3);
  });

  function removedIds(): string[] {
    return remove.mock.calls.map(([{ id }]) => id);
  }

  it("leaves the item of a task in use, and removes the others", async () => {
    tasks.on.add("personal");
    register(true);

    await expect(kind().remove?.(["a", "b"], freely)).resolves.toEqual({
      bytes: 20,
      count: 1,
    });

    expect(removedIds()).toEqual(["b"]);
  });

  it("says which item waits to be sent, and leaves it", async () => {
    storage.holdRemovalWith({
      kind: "ignored-files",
      held: () => Promise.resolve(new Set(["b"])),
    });
    register(true);

    await expect(kind().list()).resolves.toMatchObject([
      { id: "a", isWaiting: false },
      { id: "b", isWaiting: true },
      { id: "c", isWaiting: false },
    ]);
    await kind().remove?.(["a", "b"], freely);

    expect(removedIds()).toEqual(["a"]);
  });

  it("asks again before each item, so one turned on or begun to be sent meanwhile stays", async () => {
    register(true);
    const held = new Set<string>();
    storage.holdRemovalWith({
      kind: "ignored-files",
      held: () => Promise.resolve(held),
    });
    remove.mockImplementationOnce(() => {
      tasks.on.add("shared");
      held.add("c");
      return Promise.resolve(true);
    });

    await expect(kind().remove?.(["a", "b", "c"], freely)).resolves.toEqual({
      bytes: 10,
      count: 1,
    });

    expect(removedIds()).toEqual(["a"]);
  });

  it("asks for each item whether it may still leave", async () => {
    register(true);

    await kind().remove?.(["a", "b", "c"], () =>
      Promise.resolve(remove.mock.calls.length === 0),
    );

    expect(removedIds()).toEqual(["a"]);
  });

  it("tells the module that removes whether the item is still free", async () => {
    register(true);
    remove.mockImplementationOnce(async (_, isFree) => {
      const before = await isFree();
      tasks.on.add("personal");
      return before && (await isFree());
    });

    await expect(kind().remove?.(["a"], freely)).resolves.toEqual({
      bytes: 0,
      count: 0,
    });
  });

  it("gives back what was removed, and shows it gone at once", async () => {
    register(true);
    await kind().list();
    list.mockReturnValue(Promise.withResolvers<ListedItem[]>().promise);

    await expect(
      removeFrom(module, { kind: "ignored-files", ids: ["b", "unknown"] }),
    ).resolves.toEqual({ bytes: 20, count: 1 });

    const left = await kind().list();
    expect(left.map(({ id }) => id)).toEqual(["a", "c"]);
  });

  it("walks again when something was removed during a walk, so it never comes back", async () => {
    register(true);
    await kind().list();
    const old = Promise.withResolvers<ListedItem[]>();
    const before = items;
    list.mockReturnValueOnce(old.promise);
    const measuring = kind().measure();

    await removeFrom(module, { kind: "ignored-files", ids: ["b"] });
    old.resolve(before);

    await expect(measuring).resolves.toMatchObject({ bytes: 15, count: 2 });
    const left = await kind().list();
    expect(left.map(({ id }) => id)).toEqual(["a", "c"]);
  });

  it("refuses a table two kinds count", () => {
    storage.keepsTables("scripts", ["script_run"]);

    expect(() => {
      storage.keepsTables("costs", ["script_run"]);
    }).toThrow("two device kinds");
  });
});
