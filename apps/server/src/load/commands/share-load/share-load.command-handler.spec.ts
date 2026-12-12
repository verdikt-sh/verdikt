import { ClockService } from "@repo/core/modules/clock/clock.service";
import { FakeClockAdapter } from "@repo/core/test-utils/fake-adapters";
import { startPostgres } from "@repo/core/test-utils/postgres.container";
import { DatabaseMigrator } from "@repo/db/migrator/database-migrator";
import { POSTGRES_COLUMNS } from "@repo/db/postgres/postgres.database";
import { postgresMigrations } from "@repo/db/postgres/postgres.migrations";
import { ColumnConversionPlugin } from "@repo/db/table-columns/table-columns";
import type { StartedPostgreSqlContainer } from "@testcontainers/postgresql";
import { Kysely, PostgresDialect } from "kysely";
import { Pool } from "pg";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";

import { LoadSharingRepository } from "~/load/database/load-sharing.repository";
import type { LoadTables } from "~/load/database/load.tables";

import { ShareLoadCommand, type ShareLoadProps } from "./share-load.command";
import { ShareLoadCommandHandler } from "./share-load.command-handler";

const AT = new Date("2026-12-07T12:05:00.000Z");
const LATER = new Date("2026-12-07T13:05:00.000Z");

let container: StartedPostgreSqlContainer;
let db: Kysely<LoadTables>;

beforeAll(async () => {
  container = await startPostgres();
  const plain = new Kysely<LoadTables>({
    dialect: new PostgresDialect({
      pool: new Pool({ connectionString: container.getConnectionUri() }),
    }),
  });
  await new DatabaseMigrator(plain, postgresMigrations).migrateToLatest();
  db = plain.withPlugin(
    new ColumnConversionPlugin("postgres", POSTGRES_COLUMNS),
  );
});

afterEach(async () => {
  await db.deleteFrom("load_sharing").execute();
});

afterAll(async () => {
  await db?.destroy();
  await container?.stop();
});

function share(props: Partial<ShareLoadProps>, at: Date = AT): Promise<void> {
  return new ShareLoadCommandHandler(
    new LoadSharingRepository(db),
    new ClockService(new FakeClockAdapter(at)),
  ).execute(
    new ShareLoadCommand({
      memberId: "member-1",
      deviceId: "device-1",
      shares: true,
      ...props,
    }),
  );
}

describe("ShareLoadCommandHandler", () => {
  it("keeps the last answer of a device, at the server's time", async () => {
    await share({ shares: true });
    await share({ shares: false }, LATER);

    await expect(
      db.selectFrom("load_sharing").selectAll().execute(),
    ).resolves.toEqual([
      {
        device_id: "device-1",
        member_id: "member-1",
        shares: false,
        updated_at: LATER,
      },
    ]);
  });

  it("keeps the answers of two devices of a member apart", async () => {
    await share({ shares: true });
    await share({ deviceId: "device-2", shares: false });

    await expect(new LoadSharingRepository(db).all()).resolves.toEqual(
      expect.arrayContaining([
        { deviceId: "device-1", memberId: "member-1", shares: true },
        { deviceId: "device-2", memberId: "member-1", shares: false },
      ]),
    );
  });
});
