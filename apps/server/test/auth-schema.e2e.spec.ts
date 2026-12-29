import { startPostgres } from "@repo/core/test-utils/postgres.container";
import { DatabaseMigrator } from "@repo/db/migrator/database-migrator";
import { postgresMigrations } from "@repo/db/postgres/postgres.migrations";
import type { StartedPostgreSqlContainer } from "@testcontainers/postgresql";
import { getMigrations } from "better-auth/db/migration";
import { Kysely, PostgresDialect, sql } from "kysely";
import { Pool } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { AuthOptions } from "~/auth/adapters/authentication/auth.options";

describe("the tables the migrations create", () => {
  let container: StartedPostgreSqlContainer;
  let db: Kysely<unknown>;

  beforeAll(async () => {
    container = await startPostgres();
    db = new Kysely<unknown>({
      dialect: new PostgresDialect({
        pool: new Pool({ connectionString: container.getConnectionUri() }),
      }),
    });
    await new DatabaseMigrator(db, postgresMigrations).migrateToLatest();
  });

  afterAll(async () => {
    await db?.destroy();
    await container?.stop();
  });

  function planOf(logged: string[]) {
    const options = new AuthOptions({
      database: { database: { db, type: "postgres" } },
      secret: "a-test-secret-long-enough-for-better-auth",
      publicUrl: "http://localhost:3000",
      log: (level, message) => {
        logged.push(`${level}: ${message}`);
      },
    }).build();
    return getMigrations(options, { throwOnUnsafe: false });
  }

  it("are the tables, columns and indexes Better Auth expects", async () => {
    const logged: string[] = [];

    const plan = await planOf(logged);

    expect(plan.toBeCreated).toEqual([]);
    expect(plan.toBeAdded).toEqual([]);
    expect(plan.toBeAddedIndexes).toEqual([]);
    expect(plan.schemaProblems).toEqual([]);
    expect(plan.unsafeChanges).toEqual([]);
    expect(logged.filter((line) => !line.startsWith("debug:"))).toEqual([]);
  });

  it("would show Better Auth a column it needs and the migrations lack", async () => {
    await sql`alter table auth_session drop column device_name`.execute(db);
    try {
      const plan = await planOf([]);

      expect(plan.toBeAdded).toEqual([
        expect.objectContaining({
          table: "auth_session",
          fields: { device_name: expect.objectContaining({ type: "string" }) },
        }),
      ]);
    } finally {
      await sql`alter table auth_session add column device_name text`.execute(
        db,
      );
    }
  });
});
