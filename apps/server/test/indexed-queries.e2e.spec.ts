import { startPostgres } from "@repo/core/test-utils/postgres.container";
import { DatabaseMigrator } from "@repo/db/migrator/database-migrator";
import { postgresMigrations } from "@repo/db/postgres/postgres.migrations";
import type { StartedPostgreSqlContainer } from "@testcontainers/postgresql";
import { type CompiledQuery, Kysely, PostgresDialect, sql } from "kysely";
import { Pool } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { SyncPruneRepository } from "~/sync/database/sync-prune.repository";
import type { SyncTables } from "~/sync/database/sync.tables";

const ORGANIZATION = "org-1";

describe("the queries of the server that read a large table through an index", () => {
  const sent: CompiledQuery[] = [];
  let container: StartedPostgreSqlContainer;
  let pool: Pool;
  let db: Kysely<SyncTables>;

  beforeAll(async () => {
    container = await startPostgres();
    pool = new Pool({ connectionString: container.getConnectionUri() });
    db = new Kysely<SyncTables>({
      dialect: new PostgresDialect({ pool }),
      log: ({ query }) => {
        sent.push(query);
      },
    });
    await new DatabaseMigrator(db, postgresMigrations).migrateToLatest();
    await sql`
      insert into task (
        id, org_id, owner, visibility, created_at, updated_at,
        title, repo_name, position, state
      )
      values (
        'task-1', ${ORGANIZATION}, 'member-1', 'organization', now(), now(),
        'Fix the login', 'shop', 1, 'on'
      )`.execute(db);
    await sql`
      insert into document (
        id, org_id, owner, visibility, created_at, updated_at,
        task_id, path, content_hash, size
      )
      select
        'document-' || n, ${ORGANIZATION}, 'member-1', 'organization',
        now(), now(), 'task-1', n || '.md', 'hash-' || n, 10
      from generate_series(1, 20000) n`.execute(db);
    await sql`analyze`.execute(db);
  });

  afterAll(async () => {
    await db?.destroy();
    await container?.stop();
  });

  async function plansOf(read: () => Promise<unknown>): Promise<string> {
    sent.length = 0;
    await read();
    const reads = sent.filter((query) => query.sql.startsWith("select"));
    const plans = await Promise.all(
      reads.map((query) =>
        pool.query<{ "QUERY PLAN": string }>(`explain ${query.sql}`, [
          ...query.parameters,
        ]),
      ),
    );
    return plans
      .flatMap(({ rows }) => rows.map((row) => row["QUERY PLAN"]))
      .join("\n");
  }

  it("looks for a live document of a content by its hash", async () => {
    const repository = new SyncPruneRepository(db);
    const content = { organizationId: ORGANIZATION, hash: "hash-7" };

    await expect(
      plansOf(() => repository.whileUnused(content, () => Promise.resolve())),
    ).resolves.toContain("document_content_hash_index");
  });
});
