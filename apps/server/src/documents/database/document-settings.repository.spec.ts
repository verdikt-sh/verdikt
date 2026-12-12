import { startPostgres } from "@repo/core/test-utils/postgres.container";
import { DatabaseMigrator } from "@repo/db/migrator/database-migrator";
import { postgresMigrations } from "@repo/db/postgres/postgres.migrations";
import {
  DEFAULT_DOCUMENT_SETTINGS,
  DOCUMENT_UPLOAD_CEILING_BYTES,
} from "@repo/server-contract/document-path";
import type { StartedPostgreSqlContainer } from "@testcontainers/postgresql";
import { Kysely, PostgresDialect, sql } from "kysely";
import { Pool } from "pg";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";

import {
  DOCUMENT_SETTINGS,
  DocumentSettingsRepository,
} from "./document-settings.repository";
import type { DocumentsTables } from "./document.tables";

let container: StartedPostgreSqlContainer;
let db: Kysely<DocumentsTables>;
let repository: DocumentSettingsRepository;

beforeAll(async () => {
  container = await startPostgres();
  db = new Kysely<DocumentsTables>({
    dialect: new PostgresDialect({
      pool: new Pool({ connectionString: container.getConnectionUri() }),
    }),
  });
  await new DatabaseMigrator(db, postgresMigrations).migrateToLatest();
  repository = new DocumentSettingsRepository(db);
});

afterEach(async () => {
  await sql`delete from server_setting where name = ${DOCUMENT_SETTINGS}`.execute(
    db,
  );
});

afterAll(async () => {
  await db?.destroy();
  await container?.stop();
});

describe("DocumentSettingsRepository", () => {
  it("reads the default settings while the server keeps no row of its own", async () => {
    await expect(repository.read()).resolves.toEqual(DEFAULT_DOCUMENT_SETTINGS);
  });

  it("reads the kinds and the size the row of the server sets", async () => {
    await db
      .insertInto("server_setting")
      .values({
        name: DOCUMENT_SETTINGS,
        value: JSON.stringify({
          v: 1,
          value: { keptKinds: ["markdown", "html", "image"], maxBytes: 1024 },
        }),
        created_at: new Date("2026-12-09T08:00:00.000Z"),
      })
      .execute();

    await expect(repository.read()).resolves.toEqual({
      keptKinds: ["markdown", "html", "image"],
      maxBytes: 1024,
    });
  });

  it("keeps Markdown and HTML whatever the row of the server sets", async () => {
    await db
      .insertInto("server_setting")
      .values({
        name: DOCUMENT_SETTINGS,
        value: JSON.stringify({
          v: 1,
          value: { keptKinds: ["pdf", "html"], maxBytes: 1024 },
        }),
        created_at: new Date("2026-12-09T08:00:00.000Z"),
      })
      .execute();

    await expect(repository.read()).resolves.toEqual({
      keptKinds: ["markdown", "html", "pdf"],
      maxBytes: 1024,
    });
  });

  it("keeps no file above the ceiling of the route, nor a kind it does not know, whatever the row sets", async () => {
    await db
      .insertInto("server_setting")
      .values({
        name: DOCUMENT_SETTINGS,
        value: JSON.stringify({
          v: 1,
          value: {
            keptKinds: ["markdown", "html", "video"],
            maxBytes: DOCUMENT_UPLOAD_CEILING_BYTES * 2,
          },
        }),
        created_at: new Date("2026-12-09T08:00:00.000Z"),
      })
      .execute();

    await expect(repository.read()).resolves.toEqual({
      keptKinds: ["markdown", "html"],
      maxBytes: DOCUMENT_UPLOAD_CEILING_BYTES,
    });
  });
});
