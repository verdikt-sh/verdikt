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
import { ConversationsService } from "~/conversations/conversations.service";
import { ConversationCopyRepository } from "~/conversations/database/conversation-copy.repository";
import type { ChangeFeedLifecycle } from "~/sync/adapters/change-feed/change-feed.port";
import { SharedContentRepository } from "~/sync/database/shared-content.repository";
import type { PokeGateway } from "~/sync/poke/poke.gateway";
import type { SyncEpochService } from "~/sync/services/sync-epoch.service";
import { SyncService } from "~/sync/sync.service";

import {
  GetConversationInsightsQuery,
  type GetConversationInsightsProps,
} from "./get-conversation-insights.query";
import { GetConversationInsightsQueryHandler } from "./get-conversation-insights.query-handler";
import type { GetConversationInsightsResponseDto } from "./get-conversation-insights.response.dto";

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
  await db.deleteFrom("conversation_copy").execute();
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

async function addCopy(
  id: string,
  overrides: {
    sessionId?: string;
    taskId?: string;
    owner?: string;
    bytes?: number;
    at?: Date;
    orgId?: string;
  } = {},
): Promise<void> {
  const at = overrides.at ?? NOW;
  await db
    .insertInto("conversation_copy")
    .values({
      id,
      org_id: overrides.orgId ?? ORGANIZATION,
      owner: overrides.owner ?? ALEX,
      task_id: overrides.taskId ?? "task-1",
      session_id: overrides.sessionId ?? `session-${id}`,
      conversation_id: `conversation-${id}`,
      chunks: 1,
      raw_bytes: 5_000,
      stored_bytes: overrides.bytes ?? 1_000,
      created_at: at,
      updated_at: at,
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
  props: Partial<GetConversationInsightsProps> = {},
): Promise<GetConversationInsightsResponseDto> {
  return new GetConversationInsightsQueryHandler(
    new ClockService(new FakeClockAdapter(NOW)),
    accounts,
    new ConversationsService(new ConversationCopyRepository(db), accounts),
    syncService(),
  ).execute(
    new GetConversationInsightsQuery({
      period: "30d",
      repo: null,
      member: null,
      ...props,
    }),
  );
}

const NOTHING = {
  conversations: 0,
  tasks: 0,
  storedBytes: 0,
  averageBytes: 0,
  byMember: [],
  byRepo: [],
};

describe("GetConversationInsightsQueryHandler", () => {
  it("counts the conversations copied to the server, by member and by repository", async () => {
    await addTask({ ...SHARED, id: "task-1", title: "Fix the login" });
    await addTask({
      ...SHARED,
      id: "task-2",
      title: "Send the bill",
      repoName: "billing",
    });
    await addCopy("a", { bytes: 1_000 });
    await addCopy("b", { bytes: 2_000 });
    await addCopy("c", { bytes: 502, taskId: "task-2", owner: DEPARTED });
    await addCopy("theirs", { orgId: "org-2" });

    await expect(read()).resolves.toEqual({
      conversations: 3,
      tasks: 2,
      storedBytes: 3_502,
      averageBytes: 1_167,
      byMember: [
        {
          memberId: ALEX,
          name: "Alex Martin",
          conversations: 2,
          tasks: 1,
          bytes: 3_000,
        },
        {
          memberId: DEPARTED,
          name: null,
          conversations: 1,
          tasks: 1,
          bytes: 502,
        },
      ],
      byRepo: [
        { repo: "shop", conversations: 2, tasks: 1, bytes: 3_000 },
        { repo: "billing", conversations: 1, tasks: 1, bytes: 502 },
      ],
    });
  });

  it("counts two copies of one session as one conversation", async () => {
    await addCopy("first", { sessionId: "session-1", bytes: 400 });
    await addCopy("second", { sessionId: "session-1", bytes: 200 });

    await expect(read()).resolves.toMatchObject({
      conversations: 1,
      tasks: 1,
      storedBytes: 600,
      averageBytes: 600,
    });
  });

  it("names no repository for a task the organization does not share, and counts it all the same", async () => {
    await addTask({
      ...SHARED,
      id: "task-1",
      title: "My own task",
      visibility: "private",
    });
    await addCopy("a");
    await addCopy("b", { taskId: "unknown" });

    await expect(read()).resolves.toMatchObject({
      conversations: 2,
      byRepo: [{ repo: null, conversations: 2, tasks: 2, bytes: 2_000 }],
    });
    await expect(read({ repo: "shop" })).resolves.toEqual(NOTHING);
  });

  it("puts first the heavier of two members with as many conversations", async () => {
    await addCopy("a", { bytes: 100 });
    await addCopy("b", { bytes: 200, owner: DEPARTED });

    await expect(read()).resolves.toMatchObject({
      byMember: [{ memberId: DEPARTED }, { memberId: ALEX }],
    });
  });

  it("keeps only the period, the repository and the member asked for", async () => {
    await addTask({ ...SHARED, id: "task-1", title: "Fix the login" });
    await addCopy("first-day", { at: new Date("2026-12-04T00:00:00.000Z") });
    await addCopy("day-before", { at: new Date("2026-12-03T23:59:59.000Z") });
    await addCopy("other-repo", { taskId: "unknown" });
    await addCopy("other-member", { owner: DEPARTED });

    await expect(
      read({ period: "7d", repo: "shop", member: ALEX }),
    ).resolves.toMatchObject({ conversations: 1, tasks: 1 });
    await expect(read({ member: DEPARTED })).resolves.toMatchObject({
      conversations: 1,
      byMember: [{ memberId: DEPARTED }],
    });
  });

  it("has nothing to show over a period with no copy", async () => {
    await expect(read()).resolves.toEqual(NOTHING);
  });
});
