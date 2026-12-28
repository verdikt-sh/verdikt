import { startPostgres } from "@repo/core/test-utils/postgres.container";
import { DatabaseMigrator } from "@repo/db/migrator/database-migrator";
import { POSTGRES_COLUMNS } from "@repo/db/postgres/postgres.database";
import { postgresMigrations } from "@repo/db/postgres/postgres.migrations";
import { ColumnConversionPlugin } from "@repo/db/table-columns/table-columns";
import type { StartedPostgreSqlContainer } from "@testcontainers/postgresql";
import { Kysely, PostgresDialect, sql } from "kysely";
import { Pool } from "pg";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";

import type { LoadTables } from "./load.tables";
import { MemberLoadHourRepository } from "./member-load-hour.repository";
import type { MemberLoadHour } from "./member-load-hour.repository.port";

const AT = new Date("2026-12-07T12:05:00.000Z");
const HOUR = new Date("2026-12-07T11:00:00.000Z");

let container: StartedPostgreSqlContainer;
let db: Kysely<LoadTables>;
let repository: MemberLoadHourRepository;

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
  repository = new MemberLoadHourRepository(db);
});

afterEach(async () => {
  await sql`delete from member_load_hour`.execute(db);
});

afterAll(async () => {
  await db?.destroy();
  await container?.stop();
});

function hourRow(overrides: Partial<MemberLoadHour> = {}): MemberLoadHour {
  return {
    memberId: "member-1",
    deviceId: "device-1",
    hour: HOUR,
    subject: "task",
    subjectKey: "task-1",
    part: "script",
    repoName: "shop",
    repoRemote: "github.com/acme/shop",
    taskId: "task-1",
    cpuMedian: 12.5,
    cpuPeak: 80,
    memoryMedian: 6_000_000_000,
    memoryPeak: 7_000_000_000,
    minutes: 60,
    versions: ["0.5.0"],
    commits: ["abc123 feat/cart"],
    skills: ["review"],
    flows: ["ship"],
    machine: {
      chip: "Apple M3",
      cores: 8,
      memoryBytes: 17_179_869_184,
      os: "darwin",
      osVersion: "24.1.0",
    },
    createdAt: AT,
    ...overrides,
  };
}

function stored(): Promise<unknown[]> {
  return db
    .selectFrom("member_load_hour")
    .select([
      "member_id",
      "device_id",
      "hour",
      "subject_key",
      "part",
      "repo_remote",
      "memory_peak",
      "versions_json",
      "machine_memory",
    ])
    .orderBy("device_id")
    .orderBy("part")
    .execute();
}

describe("MemberLoadHourRepository", () => {
  it("stores the hours of a device and says how many it stored", async () => {
    await expect(
      repository.insertMany([hourRow(), hourRow({ part: "all" })]),
    ).resolves.toBe(2);

    await expect(stored()).resolves.toEqual([
      {
        member_id: "member-1",
        device_id: "device-1",
        hour: HOUR,
        subject_key: "task-1",
        part: "all",
        repo_remote: "github.com/acme/shop",
        memory_peak: "7000000000",
        versions_json: '{"v":1,"value":["0.5.0"]}',
        machine_memory: "17179869184",
      },
      expect.objectContaining({ part: "script" }),
    ]);
  });

  it("ignores an hour the device already sent", async () => {
    await repository.insertMany([hourRow()]);

    await expect(
      repository.insertMany([
        hourRow({ cpuPeak: 99 }),
        hourRow({ part: "all" }),
      ]),
    ).resolves.toBe(1);
    await expect(stored()).resolves.toHaveLength(2);
  });

  it("keeps the same hour of two devices of one member apart", async () => {
    await repository.insertMany([hourRow()]);

    await expect(
      repository.insertMany([hourRow({ deviceId: "device-2" })]),
    ).resolves.toBe(1);
    await expect(stored()).resolves.toHaveLength(2);
  });

  it("stores nothing for an empty batch", async () => {
    await expect(repository.insertMany([])).resolves.toBe(0);
  });
});
