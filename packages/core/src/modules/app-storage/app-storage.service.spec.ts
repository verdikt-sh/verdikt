import { CqrsModule } from "@nestjs/cqrs";
import type { TestingModule } from "@nestjs/testing";
import { CoreAppStorageModule } from "@repo/core/modules/app-storage/app-storage.module";
import type { PageCache } from "@repo/core/modules/app-storage/domain/app-storage/page-caches.catalog";
import type { DeviceKind } from "@repo/core/modules/device-storage/device-storage.service";
import { CorePreferenceModule } from "@repo/core/modules/preference/preference.module";
import { CoreProcessModule } from "@repo/core/modules/process/process.module";
import { createCoreTestingModule } from "@repo/core/test-utils/core-testing";
import {
  clearCachesOf,
  deviceKindOf,
  type FakeStoredFiles,
  fakeStoredFilesOf,
  removeFrom,
} from "@repo/core/test-utils/device-storage-testing";
import { InMemoryDatabaseDialectAdapter } from "@repo/core/test-utils/fake-adapters";
import { soloServerModules } from "@repo/core/test-utils/server-testing";
import { sqliteMigrations } from "@repo/db/sqlite/sqlite.migrations";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

const DATA = "/data/verdikt";

const FILES = {
  "app.db": 900,
  "app.db-wal": 90,
  "app.db.2026-11-14T10.bak": 800,
  "compile-cache/a.bin": 40,
  "Cache/Cache_Data/a": 16_384,
  "Code Cache/js/a": 20_000,
  "GPUCache/data_1": 400_000,
  "DawnWebGPUCache/data_1": 299_008,
  "GraphiteDawnCache/data_1": 500,
  "secrets.json": 5,
  "claude-accounts/one/.credentials.json": 6,
  "logs/host.log": 7,
  "skill-uses.jsonl": 8,
  "conversations/session-1/copy": 1000,
  "member-documents/org/plan.md": 1000,
  "left-by-an-older-version": 11,
};

describe("AppStorageService", () => {
  let module: TestingModule;
  let files: FakeStoredFiles;
  let cleared: PageCache[];
  let clears: boolean;

  beforeEach(async () => {
    cleared = [];
    clears = true;
    ({ module } = await createCoreTestingModule({
      dialect: new InMemoryDatabaseDialectAdapter(),
      migrations: sqliteMigrations,
      env: {
        VERDIKT_HOST_ADAPTERS: "fake",
        VERDIKT_DB_PATH: `${DATA}/app.db`,
        VERDIKT_LOGS_DIR: "/logs/verdikt",
      },
      imports: [
        CqrsModule.forRoot(),
        CoreProcessModule.forRoot({ watchdogArgs: [] }),
        ...soloServerModules(),
        CorePreferenceModule,
        CoreAppStorageModule.forRoot({
          pageCaches: {
            clear: (cache) => {
              cleared.push(cache);
              return Promise.resolve(clears);
            },
          },
        }),
      ],
    }));
    await module.init();
    files = fakeStoredFilesOf(module);
    for (const [path, bytes] of Object.entries(FILES)) {
      files.files.set(`${DATA}/${path}`, bytes);
    }
    files.files.set("/logs/verdikt/main.log", 70);
  });

  afterEach(async () => {
    await module.close();
  });

  async function namesOf(kind: DeviceKind): Promise<string[]> {
    return (await deviceKindOf(module, kind).list())
      .map(({ name }) => name)
      .toSorted();
  }

  it("counts each entry of the data folder in one kind, and what it does not know with the app", async () => {
    await expect(namesOf("backups")).resolves.toEqual([
      "app.db.2026-11-14T10.bak",
    ]);
    await expect(namesOf("caches")).resolves.toEqual([
      "Compiled code of the pages",
      "Graphics of the pages",
      "In use while the app runs",
      "compile-cache",
    ]);
    await expect(namesOf("accounts")).resolves.toEqual([
      "claude-accounts",
      "secrets.json",
    ]);
    await expect(namesOf("usage")).resolves.toEqual(["skill-uses.jsonl"]);
    await expect(namesOf("logs")).resolves.toEqual(["logs", "verdikt"]);
    await expect(namesOf("database")).resolves.toEqual(["The app's own files"]);
  });

  it("gives its own files as one line, of the size of them all", async () => {
    const own = Object.entries(FILES)
      .filter(([path]) =>
        ["app.db", "app.db-wal", "left-by-an-older-version"].some(
          (name) => path === name || path.startsWith(`${name}/`),
        ),
      )
      .reduce((sum, [, bytes]) => sum + bytes, 0);

    await expect(
      deviceKindOf(module, "database").list(),
    ).resolves.toMatchObject([{ id: "app-files", bytes: own }]);
    await expect(
      deviceKindOf(module, "database").measure(),
    ).resolves.toMatchObject({ bytes: own, count: 1 });
  });

  it("counts what the browser cannot clear while it runs apart from what it can", async () => {
    const items = await deviceKindOf(module, "caches").list();

    expect(
      items.map(({ id, bytes, isHeldOpen }) => [id, bytes, isHeldOpen]),
    ).toEqual([
      ["compile-cache", 40, false],
      ["page-code", 3_616, false],
      ["page-shaders", 100_992, false],
      ["page-open", 16_384 + 16_384 + 299_008 + 299_008 + 500, true],
    ]);
  });

  it("clears every cache it offers, those of the pages through the desktop", async () => {
    const freed = await clearCachesOf(module);

    expect(cleared).toEqual(["code", "shaders"]);
    expect(freed).toEqual({ bytes: 40 + 3_616 + 100_992, count: 3 });
    expect(files.files.has(`${DATA}/Code Cache/js/a`)).toBe(true);
  });

  it("leaves a cache the desktop could not clear, and what stays open", async () => {
    clears = false;

    await expect(
      removeFrom(module, { kind: "caches", ids: ["page-code", "page-open"] }),
    ).resolves.toEqual({ bytes: 0, count: 0 });
    expect(cleared).toEqual(["code"]);
  });

  it("removes a backup and the compiled code, and nothing it does not own", async () => {
    const caches = await removeFrom(module, {
      kind: "caches",
      ids: ["compile-cache", "Code Cache", "app.db", "../elsewhere"],
    });
    const backups = await removeFrom(module, {
      kind: "backups",
      ids: ["app.db.2026-11-14T10.bak", "app.db"],
    });

    expect(caches).toEqual({ bytes: 40, count: 1 });
    expect(backups).toEqual({ bytes: 800, count: 1 });
    expect(files.files.has(`${DATA}/app.db`)).toBe(true);
    expect(files.files.has(`${DATA}/Code Cache/js/a`)).toBe(true);
  });

  it("offers no removal of the database, the accounts, the logs or the usage", () => {
    for (const kind of ["database", "accounts", "logs", "usage"] as const) {
      expect(deviceKindOf(module, kind).remove).toBeNull();
    }
  });
});
