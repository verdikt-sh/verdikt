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
import type { ChangeFeedLifecycle } from "~/sync/adapters/change-feed/change-feed.port";
import { SharedContentRepository } from "~/sync/database/shared-content.repository";
import type { PokeGateway } from "~/sync/poke/poke.gateway";
import type { SyncEpochService } from "~/sync/services/sync-epoch.service";
import { SyncService } from "~/sync/sync.service";

import {
  GetCommentInsightsQuery,
  type GetCommentInsightsProps,
} from "./get-comment-insights.query";
import { GetCommentInsightsQueryHandler } from "./get-comment-insights.query-handler";
import type { GetCommentInsightsResponseDto } from "./get-comment-insights.response.dto";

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
  await db.deleteFrom("comment").execute();
  await db.deleteFrom("comment_thread").execute();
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

interface RowOverrides {
  owner?: string;
  at?: Date;
  orgId?: string;
  visibility?: "private" | "organization";
  deletedAt?: Date;
}

function synced(id: string, overrides: RowOverrides) {
  const at = overrides.at ?? NOW;
  return {
    id,
    org_id: overrides.orgId ?? ORGANIZATION,
    owner: overrides.owner ?? ALEX,
    visibility: overrides.visibility ?? "organization",
    created_at: at,
    updated_at: at,
    deleted_at: overrides.deletedAt ?? null,
    sync_seq: "1",
  };
}

async function addThread(
  id: string,
  overrides: RowOverrides & {
    taskId?: string;
    path?: string;
    resolvedAt?: Date;
  } = {},
): Promise<void> {
  await db
    .insertInto("comment_thread")
    .values({
      ...synced(id, overrides),
      task_id: overrides.taskId ?? "task-1",
      path: overrides.path ?? "docs/plan.md",
      anchor_json: "{}",
      resolved_at: overrides.resolvedAt ?? null,
      resolved_by: null,
    })
    .execute();
}

async function addComment(
  id: string,
  { threadId, ...overrides }: RowOverrides & { threadId: string },
): Promise<void> {
  await db
    .insertInto("comment")
    .values({
      ...synced(id, overrides),
      thread_id: threadId,
      body: "Looks good",
      edited_at: null,
    })
    .execute();
}

const accounts = {
  organizationId: () => ORGANIZATION,
  directory: () => Promise.resolve([{ id: ALEX, name: "Alex Martin" }]),
} as unknown as AccountsService;

function syncService(): SyncService {
  return new SyncService(
    {} as PokeGateway,
    {} as ChangeFeedLifecycle,
    new SharedContentRepository(db),
    accounts,
    {} as SyncEpochService,
  );
}

function read(
  props: Partial<GetCommentInsightsProps> = {},
): Promise<GetCommentInsightsResponseDto> {
  return new GetCommentInsightsQueryHandler(
    new ClockService(new FakeClockAdapter(NOW)),
    accounts,
    syncService(),
  ).execute(
    new GetCommentInsightsQuery({
      period: "30d",
      repo: null,
      member: null,
      ...props,
    }),
  );
}

const NOTHING = {
  threads: 0,
  previousThreads: 0,
  comments: 0,
  open: 0,
  documents: 0,
  byMember: [],
  byDocument: [],
};

const EARLIER = new Date("2026-12-08T10:00:00.000Z");

describe("GetCommentInsightsQueryHandler", () => {
  it("counts the threads and the comments, by member and by document", async () => {
    await addTask({ ...SHARED, id: "task-1", title: "Fix the login" });
    await addThread("a", { at: EARLIER });
    await addThread("b", { resolvedAt: NOW, owner: DEPARTED });
    await addThread("c", { path: "docs/spec.md", at: EARLIER });
    await addComment("1", { threadId: "a" });
    await addComment("2", { threadId: "a", at: EARLIER });
    await addComment("3", { threadId: "b", owner: DEPARTED });
    await addThread("theirs", { orgId: "org-2" });
    await addComment("theirs", { threadId: "a", orgId: "org-2" });

    await expect(read()).resolves.toEqual({
      threads: 3,
      previousThreads: 0,
      comments: 3,
      open: 2,
      documents: 2,
      byMember: [
        { memberId: ALEX, name: "Alex Martin", threads: 2, comments: 2 },
        { memberId: DEPARTED, name: null, threads: 1, comments: 1 },
      ],
      byDocument: [
        {
          taskId: "task-1",
          taskTitle: "Fix the login",
          path: "docs/plan.md",
          repo: "shop",
          threads: 2,
          open: 1,
          lastAt: NOW,
        },
        {
          taskId: "task-1",
          taskTitle: "Fix the login",
          path: "docs/spec.md",
          repo: "shop",
          threads: 1,
          open: 1,
          lastAt: EARLIER,
        },
      ],
    });
  });

  it("leaves out what was deleted, kept private, or left on a task the organization does not share", async () => {
    await addTask({ ...SHARED, id: "task-1", title: "Fix the login" });
    await addTask({
      ...SHARED,
      id: "mine",
      title: "My own task",
      visibility: "private",
    });
    await addTask({ ...SHARED, id: "gone", title: "Gone", deletedAt: NOW });
    await addThread("deleted", { deletedAt: NOW });
    await addThread("private", { visibility: "private" });
    await addThread("mine", { taskId: "mine" });
    await addThread("gone", { taskId: "gone" });
    await addComment("1", { threadId: "deleted" });
    await addComment("2", { threadId: "mine" });

    await expect(read()).resolves.toEqual(NOTHING);

    await addThread("live");
    await addComment("3", { threadId: "live", deletedAt: NOW });
    await expect(read()).resolves.toMatchObject({ threads: 1, comments: 0 });
  });

  it("counts a comment of the period on a thread older than it", async () => {
    await addTask({ ...SHARED, id: "task-1", title: "Fix the login" });
    await addThread("old", { at: new Date("2026-11-30T10:00:00.000Z") });
    await addComment("new", { threadId: "old" });

    await expect(read({ period: "7d" })).resolves.toMatchObject({
      threads: 0,
      previousThreads: 1,
      comments: 1,
      open: 0,
      documents: 1,
      byMember: [{ memberId: ALEX, threads: 0, comments: 1 }],
      byDocument: [{ threads: 0, open: 0, lastAt: NOW }],
    });
  });

  it("compares the threads with the period just before", async () => {
    await addTask({ ...SHARED, id: "task-1", title: "Fix the login" });
    await addThread("first-day", { at: new Date("2026-12-04T00:00:00.000Z") });
    await addThread("day-before", { at: new Date("2026-12-03T23:59:59.000Z") });
    await addThread("previous-first-day", {
      at: new Date("2026-11-27T00:00:00.000Z"),
    });
    await addThread("too-old", { at: new Date("2026-11-26T23:59:59.000Z") });

    await expect(read({ period: "7d" })).resolves.toMatchObject({
      threads: 1,
      previousThreads: 2,
    });
  });

  it("keeps only the repository and the member asked for", async () => {
    await addTask({ ...SHARED, id: "task-1", title: "Fix the login" });
    await addTask({
      ...SHARED,
      id: "task-2",
      title: "Send the bill",
      repoName: "billing",
    });
    await addThread("a");
    await addComment("1", { threadId: "a", owner: DEPARTED });
    await addThread("b", { taskId: "task-2" });
    await addComment("2", { threadId: "b" });

    await expect(read({ member: DEPARTED })).resolves.toMatchObject({
      threads: 0,
      comments: 1,
      byMember: [{ memberId: DEPARTED }],
    });
    await expect(read({ repo: "billing" })).resolves.toMatchObject({
      threads: 1,
      comments: 1,
      byDocument: [{ repo: "billing" }],
    });
  });

  it("shows 50 documents at most and counts them all", async () => {
    await addTask({ ...SHARED, id: "task-1", title: "Fix the login" });
    for (let index = 0; index < 51; index += 1) {
      await addThread(String(index), { path: `docs/${String(index)}.md` });
    }

    const { documents, byDocument } = await read();
    expect(documents).toBe(51);
    expect(byDocument).toHaveLength(50);
  });

  it("has nothing to show over a period with no thread", async () => {
    await expect(read()).resolves.toEqual(NOTHING);
  });
});
