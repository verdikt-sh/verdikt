import { startPostgres } from "@repo/core/test-utils/postgres.container";
import { DatabaseMigrator } from "@repo/db/migrator/database-migrator";
import { POSTGRES_COLUMNS } from "@repo/db/postgres/postgres.database";
import { postgresMigrations } from "@repo/db/postgres/postgres.migrations";
import { ColumnConversionPlugin } from "@repo/db/table-columns/table-columns";
import type { StartedPostgreSqlContainer } from "@testcontainers/postgresql";
import { Kysely, PostgresDialect, sql } from "kysely";
import { Pool } from "pg";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";

import { FrictionRepository } from "./friction.repository";
import type { MemberFriction } from "./friction.repository.port";
import type { FrictionsTables } from "./frictions.tables";

const AT = new Date("2026-12-07T12:05:00.000Z");

let container: StartedPostgreSqlContainer;
let db: Kysely<FrictionsTables>;
let repository: FrictionRepository;

beforeAll(async () => {
  container = await startPostgres();
  const plain = new Kysely<FrictionsTables>({
    dialect: new PostgresDialect({
      pool: new Pool({ connectionString: container.getConnectionUri() }),
    }),
  });
  await new DatabaseMigrator(plain, postgresMigrations).migrateToLatest();
  db = plain.withPlugin(
    new ColumnConversionPlugin("postgres", POSTGRES_COLUMNS),
  );
  repository = new FrictionRepository(db);
});

afterEach(async () => {
  await sql`delete from friction`.execute(db);
});

afterAll(async () => {
  await db?.destroy();
  await container?.stop();
});

function friction(overrides: Partial<MemberFriction> = {}): MemberFriction {
  return {
    memberId: "member-1",
    id: "friction-1",
    orgId: "org-1",
    taskId: "task-1",
    sessionId: "session-1",
    repoName: "shop",
    repoRemote: null,
    sentence: "The test helper is undocumented.",
    model: "opus",
    claudeCodeVersion: null,
    agent: "claude",
    agentVersion: null,
    reportedAt: AT,
    receivedAt: AT,
    ...overrides,
  };
}

describe("FrictionRepository", () => {
  it("inserts each friction once per member and id, and counts only those it inserted", async () => {
    await expect(repository.insertMany([friction()])).resolves.toBe(1);
    await expect(
      repository.insertMany([
        friction(),
        friction({ id: "friction-2" }),
        friction({ memberId: "member-2" }),
      ]),
    ).resolves.toBe(2);
    await expect(repository.insertMany([])).resolves.toBe(0);
  });

  it("pages and counts the frictions that match, newest first", async () => {
    await repository.insertMany([
      friction({ id: "a", reportedAt: new Date("2026-12-07T10:00:00.000Z") }),
      friction({ id: "b", reportedAt: new Date("2026-12-07T11:00:00.000Z") }),
      friction({ id: "c", repoName: "billing" }),
      friction({ id: "d", orgId: "org-2", repoName: "theirs" }),
    ]);
    const filters = {
      orgId: "org-1",
      since: new Date("2026-12-07T00:00:00.000Z"),
      until: null,
      repoName: "shop",
      memberId: null,
      search: "HELPER",
    };

    await expect(repository.page(filters, 1)).resolves.toMatchObject([
      { id: "b", repoName: "shop" },
    ]);
    await expect(repository.count(filters)).resolves.toBe(2);
    expect((await repository.repoNames("org-1", null)).toSorted()).toEqual([
      "billing",
      "shop",
    ]);
  });
});
