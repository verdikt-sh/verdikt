import type { DatabaseDialectPort } from "@repo/core/modules/database/adapters/database-dialect/database-dialect.port";
import { InMemoryDatabaseDialectAdapter } from "@repo/core/modules/database/adapters/database-dialect/in-memory-database-dialect.adapter";
import { PostgresDatabaseDialectAdapter } from "@repo/core/modules/database/adapters/database-dialect/postgres-database-dialect.adapter";
import { SqliteDatabaseDialectAdapter } from "@repo/core/modules/database/adapters/database-dialect/sqlite-database-dialect.adapter";
import { FakeLoggerAdapter } from "@repo/core/modules/logging/adapters/logger/fake-logger.adapter";
import { startPostgres } from "@repo/core/test-utils/postgres.container";
import type { DatabaseKind } from "@repo/db/table-columns/table-columns";
import type { StartedPostgreSqlContainer } from "@testcontainers/postgresql";
import { Kysely, sql } from "kysely";

export const TEST_DATABASE_VARIABLE = "VERDIKT_TEST_DATABASE";

export interface DatabaseUnderTest {
  kind: DatabaseKind;
  dialect: () => DatabaseDialectPort;
  reset: () => Promise<void>;
  stop: () => Promise<void>;
}

export function testDatabaseKind(
  env: NodeJS.ProcessEnv = process.env,
): DatabaseKind {
  const value = env[TEST_DATABASE_VARIABLE] ?? "sqlite";
  if (value !== "sqlite" && value !== "postgres") {
    throw new TypeError(
      `${TEST_DATABASE_VARIABLE} is "${value}", and only "sqlite" or "postgres" name a database to test against`,
    );
  }
  return value;
}

export function databaseInFile(filename: string): DatabaseDialectPort {
  return new SqliteDatabaseDialectAdapter({ filename });
}

export async function startDatabaseUnderTest(
  kind: DatabaseKind = testDatabaseKind(),
): Promise<DatabaseUnderTest> {
  if (kind === "sqlite") {
    return {
      kind,
      dialect: () => new InMemoryDatabaseDialectAdapter(),
      reset: () => Promise.resolve(),
      stop: () => Promise.resolve(),
    };
  }
  const container = await startPostgres();
  return postgresUnderTest(container);
}

function postgresUnderTest(
  container: StartedPostgreSqlContainer,
): DatabaseUnderTest {
  const connectionString = container.getConnectionUri();
  const dialect = () =>
    new PostgresDatabaseDialectAdapter({ connectionString });
  return {
    kind: "postgres",
    dialect,
    reset: async () => {
      const admin = new Kysely<unknown>({
        dialect: dialect().createDialect(new FakeLoggerAdapter()),
      });
      try {
        await sql`drop schema public cascade`.execute(admin);
        await sql`create schema public`.execute(admin);
      } finally {
        await admin.destroy();
      }
    },
    stop: async () => {
      await container.stop();
    },
  };
}
