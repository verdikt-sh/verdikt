import { ClockService } from "@repo/core/modules/clock/clock.service";
import { FakeClockAdapter } from "@repo/core/test-utils/fake-adapters";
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

import type { AccountsService } from "~/accounts/accounts.service";
import { FrictionRepository } from "~/frictions/database/friction.repository";
import { FrictionsService } from "~/frictions/frictions.service";
import { ListInsightFiltersQuery } from "~/insights/queries/list-insight-filters/list-insight-filters.query";
import { ListInsightFiltersQueryHandler } from "~/insights/queries/list-insight-filters/list-insight-filters.query-handler";
import type { ChangeFeedLifecycle } from "~/sync/adapters/change-feed/change-feed.port";
import { SharedContentRepository } from "~/sync/database/shared-content.repository";
import type { PokeGateway } from "~/sync/poke/poke.gateway";
import type { SyncEpochService } from "~/sync/services/sync-epoch.service";
import { SyncService } from "~/sync/sync.service";

import {
  ListInsightFrictionsQuery,
  type ListInsightFrictionsProps,
} from "./list-insight-frictions.query";
import { ListInsightFrictionsQueryHandler } from "./list-insight-frictions.query-handler";
import type { ListInsightFrictionsResponseDto } from "./list-insight-frictions.response.dto";

const NOW = new Date("2026-12-10T15:42:00.000Z");
const ORGANIZATION = "org-1";
const ALEX = "member-alex";
const DEPARTED = "member-departed";

type Database = PostgresDatabase & SyncSeqTables;

let container: StartedPostgreSqlContainer;
let db: Kysely<Database>;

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
});

afterEach(async () => {
  await db.deleteFrom("task").execute();
  await db.deleteFrom("friction").execute();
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

async function addFriction(
  id: string,
  overrides: {
    sentence?: string;
    taskId?: string;
    memberId?: string;
    repoName?: string;
    at?: Date;
    orgId?: string;
  } = {},
): Promise<void> {
  await db
    .insertInto("friction")
    .values({
      id,
      member_id: overrides.memberId ?? ALEX,
      org_id: overrides.orgId ?? ORGANIZATION,
      task_id: overrides.taskId ?? "task-1",
      session_id: "session-1",
      repo_name: overrides.repoName ?? "shop",
      repo_remote: null,
      sentence: overrides.sentence ?? "The test helper is undocumented.",
      model: null,
      claude_code_version: null,
      reported_at: overrides.at ?? NOW,
      received_at: NOW,
    })
    .execute();
}

function services(): {
  accounts: AccountsService;
  frictions: FrictionsService;
  sync: SyncService;
} {
  const accounts = {
    organizationId: () => ORGANIZATION,
    directory: () => Promise.resolve([{ id: ALEX, name: "Alex Martin" }]),
  } as unknown as AccountsService;
  return {
    accounts,
    frictions: new FrictionsService(new FrictionRepository(db), accounts),
    sync: new SyncService(
      {} as PokeGateway,
      {} as ChangeFeedLifecycle,
      new SharedContentRepository(db),
      accounts,
      {} as SyncEpochService,
    ),
  };
}

function list(
  props: Partial<ListInsightFrictionsProps> = {},
): Promise<ListInsightFrictionsResponseDto> {
  const { accounts, frictions, sync } = services();
  return new ListInsightFrictionsQueryHandler(
    new ClockService(new FakeClockAdapter(NOW)),
    accounts,
    frictions,
    sync,
  ).execute(
    new ListInsightFrictionsQuery({
      period: "30d",
      repo: null,
      member: null,
      search: "",
      ...props,
    }),
  );
}

async function listedIds(
  props: Partial<ListInsightFrictionsProps>,
): Promise<string[]> {
  return (await list(props)).rows.map(({ id }) => id);
}

describe("ListInsightFrictionsQueryHandler", () => {
  it("lists the organization's frictions newest first, with the task and the member they came from", async () => {
    await addTask({ ...SHARED, id: "task-1", title: "Fix the login" });
    await addFriction("older", { at: new Date("2026-12-08T10:00:00.000Z") });
    await addFriction("newer", { sentence: "`pnpm` is slow." });
    await addFriction("theirs", { orgId: "org-2" });

    await expect(list()).resolves.toEqual({
      total: 2,
      rows: [
        {
          id: "newer",
          sentence: "`pnpm` is slow.",
          taskTitle: "Fix the login",
          repo: "shop",
          memberId: ALEX,
          memberName: "Alex Martin",
          at: NOW,
        },
        expect.objectContaining({
          id: "older",
          at: new Date("2026-12-08T10:00:00.000Z"),
        }),
      ],
    });
  });

  it("names neither a departed member nor a task the organization does not share", async () => {
    await addTask({
      ...SHARED,
      id: "mine",
      title: "My own task",
      visibility: "private",
    });
    await addFriction("friction", { memberId: DEPARTED, taskId: "mine" });

    await expect(list()).resolves.toMatchObject({
      rows: [{ memberId: DEPARTED, memberName: null, taskTitle: null }],
    });
  });

  it("keeps only the period, the repository and the member asked for", async () => {
    await addFriction("first-day", {
      at: new Date("2026-12-04T00:00:00.000Z"),
    });
    await addFriction("day-before", {
      at: new Date("2026-12-03T23:59:59.000Z"),
    });
    await addFriction("other-repo", { repoName: "billing" });
    await addFriction("other-member", { memberId: DEPARTED });

    await expect(
      listedIds({ period: "7d", repo: "shop", member: ALEX }),
    ).resolves.toEqual(["first-day"]);
    await expect(listedIds({ member: DEPARTED })).resolves.toEqual([
      "other-member",
    ]);
    await expect(listedIds({ repo: "billing" })).resolves.toEqual([
      "other-repo",
    ]);
  });

  it("searches the sentences whatever their case, and takes the search as it is written", async () => {
    await addFriction("percent", { sentence: "Coverage stays under 80%." });
    await addFriction("other", { sentence: "The Lint is slow." });

    await expect(listedIds({ search: " lint " })).resolves.toEqual(["other"]);
    await expect(listedIds({ search: "%" })).resolves.toEqual(["percent"]);
    await expect(list({ search: "nothing" })).resolves.toEqual({
      total: 0,
      rows: [],
    });
  });

  it("shows 200 frictions at most and counts them all", async () => {
    for (let index = 0; index < 201; index += 1) {
      await addFriction(`friction-${String(index)}`);
    }

    const { total, rows } = await list();
    expect(total).toBe(201);
    expect(rows).toHaveLength(200);
  });
});

describe("ListInsightFiltersQueryHandler", () => {
  it("offers the members, and the repositories of the tasks and of the frictions", async () => {
    await addTask({ ...SHARED, id: "task-1", title: "Fix the login" });
    await addFriction("shop");
    await addFriction("billing", { repoName: "billing" });

    const { accounts, frictions, sync } = services();
    const handler = new ListInsightFiltersQueryHandler(
      accounts,
      frictions,
      sync,
    );
    await expect(
      handler.execute(new ListInsightFiltersQuery({ member: null })),
    ).resolves.toEqual({
      members: [{ id: ALEX, name: "Alex Martin" }],
      repos: ["billing", "shop"],
    });
    await expect(
      handler.execute(new ListInsightFiltersQuery({ member: "someone-else" })),
    ).resolves.toEqual({ members: [], repos: [] });
  });
});
