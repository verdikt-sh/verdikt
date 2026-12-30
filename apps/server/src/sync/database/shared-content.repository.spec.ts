import { startPostgres } from "@repo/core/test-utils/postgres.container";
import { DatabaseMigrator } from "@repo/db/migrator/database-migrator";
import {
  POSTGRES_COLUMNS,
  type PostgresDatabase,
  type SyncSeqTables,
} from "@repo/db/postgres/postgres.database";
import { postgresMigrations } from "@repo/db/postgres/postgres.migrations";
import { ColumnConversionPlugin } from "@repo/db/table-columns/table-columns";
import type { StartedPostgreSqlContainer } from "@testcontainers/postgresql";
import { Kysely, PostgresDialect } from "kysely";
import { Pool } from "pg";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";

import { SharedContentRepository } from "./shared-content.repository";

const NOW = new Date("2026-12-10T15:42:00.000Z");
const ORGANIZATION = "org-1";
const ALEX = "member-alex";

type Database = PostgresDatabase & SyncSeqTables;

let container: StartedPostgreSqlContainer;
let db: Kysely<Database>;
let repository: SharedContentRepository;

beforeAll(async () => {
  container = await startPostgres();
  const plain = new Kysely<Database>({
    dialect: new PostgresDialect({
      pool: new Pool({ connectionString: container.getConnectionUri() }),
    }),
  });
  await new DatabaseMigrator(plain, postgresMigrations).migrateToLatest();
  db = plain.withPlugin(
    new ColumnConversionPlugin("postgres", POSTGRES_COLUMNS),
  );
  repository = new SharedContentRepository(db);
});

afterEach(async () => {
  await db.deleteFrom("task").execute();
});

afterAll(async () => {
  await db?.destroy();
  await container?.stop();
});

async function addTask(task: {
  id: string;
  title: string;
  repoName: string;
  visibility: "private" | "organization";
  orgId: string;
  deletedAt: Date | null;
}): Promise<void> {
  await db
    .insertInto("task")
    .values({
      id: task.id,
      org_id: task.orgId,
      owner: ALEX,
      visibility: task.visibility,
      created_at: NOW,
      updated_at: NOW,
      deleted_at: task.deletedAt,
      title: task.title,
      repo_name: task.repoName,
      repo_remote: null,
      branch: null,
      position: 1,
      archived_at: null,
      archived_documents: null,
      sync_seq: "1",
    })
    .execute();
}

const SHARED = {
  repoName: "shop",
  visibility: "organization",
  orgId: ORGANIZATION,
  deletedAt: null,
} as const;

describe("SharedContentRepository", () => {
  it("finds the organization's tasks by id, never a personal, deleted or foreign one", async () => {
    await addTask({ ...SHARED, id: "shared", title: "Fix the login" });
    await addTask({
      ...SHARED,
      id: "private",
      title: "My own",
      visibility: "private",
    });
    await addTask({ ...SHARED, id: "gone", title: "Gone", deletedAt: NOW });
    await addTask({
      ...SHARED,
      id: "foreign",
      title: "Theirs",
      orgId: "org-2",
    });

    await expect(
      repository.tasks({
        organizationId: ORGANIZATION,
        ids: ["shared", "private", "gone", "foreign", "unknown"],
      }),
    ).resolves.toEqual([
      { id: "shared", title: "Fix the login", repoName: "shop" },
    ]);
  });

  it("finds the tasks among more ids than one query takes parameters", async () => {
    await addTask({ ...SHARED, id: "first", title: "Fix the login" });
    await addTask({
      ...SHARED,
      id: 'a "last" \\ {one},',
      title: "Fix the cart",
    });
    const unknown = Array.from({ length: 70_000 }, (_, index) => `no-${index}`);

    const found = await repository.tasks({
      organizationId: ORGANIZATION,
      ids: ["first", ...unknown, 'a "last" \\ {one},'],
    });

    expect(found.map((task) => task.title).toSorted()).toEqual([
      "Fix the cart",
      "Fix the login",
    ]);
  });

  it("finds no task when asked for none", async () => {
    await expect(
      repository.tasks({ organizationId: ORGANIZATION, ids: [] }),
    ).resolves.toEqual([]);
  });

  it("names each repository of the organization's tasks once", async () => {
    await addTask({ ...SHARED, id: "a", title: "A" });
    await addTask({ ...SHARED, id: "b", title: "B" });
    await addTask({
      ...SHARED,
      id: "c",
      title: "C",
      repoName: "secret",
      visibility: "private",
    });

    const inNorthwind = { organizationId: ORGANIZATION };
    await expect(
      repository.repoNames({ ...inNorthwind, memberId: null }),
    ).resolves.toEqual(["shop"]);
    await expect(
      repository.repoNames({ ...inNorthwind, memberId: "someone-else" }),
    ).resolves.toEqual([]);
  });
});
