import type { INestApplicationContext } from "@nestjs/common";
import { NestFactory } from "@nestjs/core";
import { AppStorageService } from "@repo/core/modules/app-storage/app-storage.service";
import { DeviceStorageService } from "@repo/core/modules/device-storage/device-storage.service";
import { HostModule, TEST_AGENTS_DB } from "@repo/host/host.module";
import { type Kysely, sql } from "kysely";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

const SILENT_KEYCHAIN = {
  encrypt: () => Promise.resolve(null),
  decrypt: () => Promise.resolve(null),
};

describe("what this device keeps", () => {
  let app: INestApplicationContext;

  async function liveTables(): Promise<string[]> {
    const { rows } = await sql<{ name: string }>`
      select name from sqlite_schema
      where type = 'table' and name not like 'sqlite_%'
      order by name`.execute(app.get<symbol, Kysely<unknown>>(TEST_AGENTS_DB));
    return rows.map(({ name }) => name);
  }

  beforeEach(async () => {
    app = await NestFactory.createApplicationContext(
      HostModule.forRoot({
        env: { VERDIKT_APP_VERSION: "9.9.9", VERDIKT_HOST_ADAPTERS: "fake" },
        run: null,
        cipher: SILENT_KEYCHAIN,
        testServerFile: null,
      }),
      { logger: false },
    );
  });

  afterEach(async () => {
    await app.close();
  });

  it("counts every table of the database in a device kind, or says why the app needs it", async () => {
    const kept = app.get(DeviceStorageService).keptTables();
    const reasons = app.get(AppStorageService).tableReasons();
    const live = await liveTables();

    expect(live.length).toBeGreaterThan(50);
    expect(
      live.filter((table) => !kept.has(table) && !(table in reasons)),
    ).toEqual([]);
  });

  it("says nothing of a table that is gone, nor twice of the same one", async () => {
    const kept = app.get(DeviceStorageService).keptTables();
    const reasons = app.get(AppStorageService).tableReasons();
    const live = new Set(await liveTables());

    expect(
      [...kept.keys(), ...Object.keys(reasons)].filter(
        (table) => !live.has(table),
      ),
    ).toEqual([]);
    expect(Object.keys(reasons).filter((table) => kept.has(table))).toEqual([]);
  });

  it("registers every device kind there is", () => {
    const storage = app.get(DeviceStorageService);

    expect(storage.missingKinds()).toEqual([]);
  });
});
