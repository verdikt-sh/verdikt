import { ClockService } from "@repo/core/modules/clock/clock.service";
import { FakeClockAdapter } from "@repo/core/test-utils/fake-adapters";
import { startPostgres } from "@repo/core/test-utils/postgres.container";
import { DatabaseMigrator } from "@repo/db/migrator/database-migrator";
import { POSTGRES_COLUMNS } from "@repo/db/postgres/postgres.database";
import { postgresMigrations } from "@repo/db/postgres/postgres.migrations";
import { ColumnConversionPlugin } from "@repo/db/table-columns/table-columns";
import type { StartedPostgreSqlContainer } from "@testcontainers/postgresql";
import { Kysely, PostgresDialect, sql } from "kysely";
import { Pool } from "pg";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";

import type { LoadTables } from "~/load/database/load.tables";
import { MemberLoadHourRepository } from "~/load/database/member-load-hour.repository";

import {
  type SentLoadHour,
  StoreLoadHoursCommand,
} from "./store-load-hours.command";
import { StoreLoadHoursCommandHandler } from "./store-load-hours.command-handler";

const AT = new Date("2026-12-07T12:05:00.000Z");
const HOUR = new Date("2026-12-07T11:00:00.000Z");

let container: StartedPostgreSqlContainer;
let db: Kysely<LoadTables>;
let handler: StoreLoadHoursCommandHandler;
let keeps = true;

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
  handler = new StoreLoadHoursCommandHandler(
    new MemberLoadHourRepository(db),
    new ClockService(new FakeClockAdapter(AT)),
    { keeps: () => Promise.resolve(keeps) },
  );
});

afterEach(async () => {
  keeps = true;
  await sql`delete from member_load_hour`.execute(db);
});

afterAll(async () => {
  await db?.destroy();
  await container?.stop();
});

function sent(overrides: Partial<SentLoadHour> = {}): SentLoadHour {
  return {
    hour: HOUR,
    subject: "app",
    subjectKey: "",
    part: "all",
    repoName: null,
    repoRemote: null,
    taskId: null,
    cpuMedian: 3,
    cpuPeak: 40,
    memoryMedian: 300_000_000,
    memoryPeak: 400_000_000,
    minutes: 60,
    versions: ["0.5.0"],
    commits: [],
    skills: [],
    flows: [],
    machine: {
      chip: "Apple M3",
      cores: 8,
      memoryBytes: 17_179_869_184,
      os: "darwin",
      osVersion: "24.1.0",
    },
    ...overrides,
  };
}

function command(device: string, hours: SentLoadHour[]): StoreLoadHoursCommand {
  return new StoreLoadHoursCommand({
    memberId: "member-1",
    deviceId: device,
    hours,
  });
}

describe("StoreLoadHoursCommandHandler", () => {
  it("accepts the hours without keeping any when the organisation keeps none", async () => {
    keeps = false;

    await expect(
      handler.execute(command("device-1", [sent()])),
    ).resolves.toEqual({ stored: 0 });
    await expect(
      db.selectFrom("member_load_hour").select("member_id").execute(),
    ).resolves.toEqual([]);
  });

  it("keeps no repo hour an older desktop still sends, since it mixes the load of several organisations' tasks", async () => {
    await expect(
      handler.execute(
        command("device-1", [
          sent(),
          sent({ subject: "repo", subjectKey: "shop", repoName: "shop" }),
        ]),
      ),
    ).resolves.toEqual({ stored: 1 });

    await expect(
      db.selectFrom("member_load_hour").select("subject").execute(),
    ).resolves.toEqual([{ subject: "app" }]);
  });

  it("stores the hours under the member and the device that sent them, at the server's time", async () => {
    await expect(
      handler.execute(command("device-1", [sent()])),
    ).resolves.toEqual({ stored: 1 });

    await expect(
      db
        .selectFrom("member_load_hour")
        .select(["member_id", "device_id", "created_at"])
        .execute(),
    ).resolves.toEqual([
      { member_id: "member-1", device_id: "device-1", created_at: AT },
    ]);
  });

  it("counts only the hours it did not have, so a resent batch stores none", async () => {
    await handler.execute(command("device-1", [sent()]));

    await expect(
      handler.execute(command("device-1", [sent()])),
    ).resolves.toEqual({ stored: 0 });
    await expect(
      handler.execute(command("device-2", [sent()])),
    ).resolves.toEqual({ stored: 1 });
  });
});
