import { randomUUIDv7 } from "node:crypto";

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
import type { SkillUseTable } from "@repo/db/postgres/tables/skill-use.table";
import { ColumnConversionPlugin } from "@repo/db/table-columns/table-columns";
import type { StartedPostgreSqlContainer } from "@testcontainers/postgresql";
import { Kysely, PostgresDialect } from "kysely";
import { Pool } from "pg";
import {
  afterAll,
  afterEach,
  beforeAll,
  describe,
  expect,
  it,
  vi,
} from "vitest";

import type { AccountsService } from "~/accounts/accounts.service";
import { ConversationsService } from "~/conversations/conversations.service";
import { ConversationCopyRepository } from "~/conversations/database/conversation-copy.repository";
import { FrictionRepository } from "~/frictions/database/friction.repository";
import { FrictionsService } from "~/frictions/frictions.service";
import { SkillUseFiguresRepository } from "~/skill-uses/database/skill-use-figures.repository";
import { FlowStartDomainService } from "~/skill-uses/domain/flow-start/flow-start.domain-service";
import { SkillUsesService } from "~/skill-uses/skill-uses.service";
import type { StorageService, StoredToday } from "~/storage/storage.service";
import type { ChangeFeedLifecycle } from "~/sync/adapters/change-feed/change-feed.port";
import { SharedContentRepository } from "~/sync/database/shared-content.repository";
import type { PokeGateway } from "~/sync/poke/poke.gateway";
import type { SyncEpochService } from "~/sync/services/sync-epoch.service";
import { SyncService } from "~/sync/sync.service";

import {
  GetInsightsOverviewQuery,
  type GetInsightsOverviewProps,
} from "./get-insights-overview.query";
import { GetInsightsOverviewQueryHandler } from "./get-insights-overview.query-handler";
import type { GetInsightsOverviewResponseDto } from "./get-insights-overview.response.dto";

const NOW = new Date("2026-12-10T15:42:00.000Z");
const FIRST_DAY = new Date("2026-12-04T00:00:00.000Z");
const PREVIOUS = new Date("2026-12-03T23:59:59.000Z");
const PREVIOUS_FIRST_DAY = new Date("2026-11-27T00:00:00.000Z");
const BEFORE_THAT = new Date("2026-11-26T23:59:59.000Z");
const ORGANIZATION = "org-1";
const ALEX = "member-alex";
const SAM = "member-sam";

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
  await db.deleteFrom("conversation_copy").execute();
  await db.deleteFrom("friction").execute();
  await db.deleteFrom("skill_use").execute();
  await db.deleteFrom("task").execute();
});

afterAll(async () => {
  await db?.destroy();
  await container?.stop();
});

interface Made {
  at?: Date;
  memberId?: string;
  repo?: string;
}

function synced(at: Date, owner: string) {
  return {
    org_id: ORGANIZATION,
    owner,
    visibility: "organization",
    created_at: at,
    updated_at: at,
    deleted_at: null,
    sync_seq: "1",
  } as const;
}

async function addTask(id: string, repo: string): Promise<void> {
  await db
    .insertInto("task")
    .values({
      ...synced(NOW, ALEX),
      id,
      title: `Work on ${repo}`,
      repo_name: repo,
      repo_remote: null,
      branch: null,
      position: 1,
      archived_at: null,
      archived_documents: null,
    })
    .execute();
}

async function addUse(
  { at = NOW, memberId = ALEX, repo = "shop" }: Made,
  use: Partial<SkillUseTable> = {},
): Promise<void> {
  await db
    .insertInto("skill_use")
    .values({
      id: randomUUIDv7(),
      org_id: ORGANIZATION,
      member_id: memberId,
      at,
      skill: "acme:review",
      level: "organisation",
      caller: "person",
      flow: null,
      flow_level: null,
      flow_run: null,
      flow_step: null,
      flow_steps: null,
      repo,
      task_id: repo,
      session_id: "session-1",
      conversation_id: null,
      model: null,
      effort: null,
      created_at: at,
      ...use,
    })
    .execute();
}

async function addFriction(
  { at = NOW, memberId = ALEX, repo = "shop" }: Made,
  id: string = randomUUIDv7(),
): Promise<void> {
  await db
    .insertInto("friction")
    .values({
      id,
      member_id: memberId,
      org_id: ORGANIZATION,
      task_id: repo,
      session_id: "session-1",
      repo_name: repo,
      repo_remote: null,
      sentence: "The test helper is undocumented.",
      model: null,
      claude_code_version: null,
      reported_at: at,
      received_at: NOW,
    })
    .execute();
}

async function addConversation({
  at = NOW,
  memberId = ALEX,
  repo = "shop",
}: Made): Promise<void> {
  const id = randomUUIDv7();
  await db
    .insertInto("conversation_copy")
    .values({
      id,
      owner: memberId,
      conversation_id: id,
      org_id: ORGANIZATION,
      task_id: repo,
      session_id: id,
      chunks: 1,
      raw_bytes: 5_000,
      stored_bytes: 1_000,
      created_at: at,
      updated_at: at,
    })
    .execute();
}

async function addComment({
  at = NOW,
  memberId = ALEX,
  repo = "shop",
}: Made): Promise<void> {
  const thread = randomUUIDv7();
  await db
    .insertInto("comment_thread")
    .values({
      ...synced(at, memberId),
      id: thread,
      task_id: repo,
      path: "docs/plan.md",
      anchor_json: "{}",
      resolved_at: null,
      resolved_by: null,
    })
    .execute();
  await db
    .insertInto("comment")
    .values({
      ...synced(at, memberId),
      id: randomUUIDv7(),
      thread_id: thread,
      body: "Why this?",
    })
    .execute();
}

async function addOneOfEach(made: Made): Promise<void> {
  await addUse(made);
  await addFriction(made);
  await addConversation(made);
  await addComment(made);
}

const stored = vi
  .fn<() => Promise<StoredToday | null>>()
  .mockResolvedValue(null);

const storage = {
  stored,
} as unknown as StorageService;

function read(
  props: Partial<GetInsightsOverviewProps> = {},
): Promise<GetInsightsOverviewResponseDto> {
  const accounts = {
    organizationId: () => ORGANIZATION,
    directory: () => Promise.resolve([{ id: ALEX, name: "Alex Martin" }]),
  } as unknown as AccountsService;
  return new GetInsightsOverviewQueryHandler(
    new ClockService(new FakeClockAdapter(NOW)),
    accounts,
    new ConversationsService(new ConversationCopyRepository(db), accounts),
    new FrictionsService(new FrictionRepository(db), accounts),
    new SkillUsesService(
      new SkillUseFiguresRepository(db),
      new FlowStartDomainService(),
      accounts,
    ),
    new SyncService(
      {} as PokeGateway,
      {} as ChangeFeedLifecycle,
      new SharedContentRepository(db),
      accounts,
      {} as SyncEpochService,
    ),
    storage,
  ).execute(
    new GetInsightsOverviewQuery({
      period: "7d",
      repo: null,
      member: null,
      ...props,
    }),
  );
}

const NONE = { current: 0, previous: 0 };

async function tilesWithoutRuns(
  props: Partial<GetInsightsOverviewProps>,
): Promise<{ current: number; previous: number }[]> {
  const { flowStarts: _, ...tiles } = (await read(props)).tiles;
  return Object.values(tiles);
}

describe("GetInsightsOverviewQueryHandler", () => {
  it("shows an organization without anything yet", async () => {
    const { tiles, perDay, topSkills, latestFrictions } = await read();

    expect(tiles).toEqual({
      skillUses: NONE,
      flowStarts: NONE,
      frictions: NONE,
      conversations: NONE,
      comments: NONE,
    });
    expect(perDay).toHaveLength(7);
    expect(perDay.every(({ uses }) => uses === 0)).toBe(true);
    expect(topSkills).toEqual([]);
    expect(latestFrictions).toEqual([]);
  });

  it("says what the server stores, once it measured it", async () => {
    expect((await read()).stored).toBeNull();

    const today = { bytes: 41, disk: { total: 200, free: 150 } };
    stored.mockResolvedValueOnce(today);
    await expect(read()).resolves.toMatchObject({ stored: today });
  });

  it("counts the period, and the one of the same length before it", async () => {
    await addTask("shop", "shop");
    for (const at of [
      NOW,
      FIRST_DAY,
      PREVIOUS,
      PREVIOUS_FIRST_DAY,
      BEFORE_THAT,
    ]) {
      await addOneOfEach({ at });
    }
    await addOneOfEach({});

    const tile = { current: 3, previous: 2 };
    expect((await read()).tiles).toEqual({
      skillUses: tile,
      flowStarts: NONE,
      frictions: tile,
      conversations: tile,
      comments: tile,
    });
  });

  it("counts a flow's run in the period it started in", async () => {
    const step = {
      caller: "flow",
      flow: "ship",
      flow_level: "project",
      flow_steps: 2,
    };
    await addUse(
      { at: PREVIOUS },
      { ...step, flow_run: "run-1", flow_step: 0 },
    );
    await addUse({}, { ...step, flow_run: "session-2", flow_step: 1 });
    await addUse({}, { ...step, flow_run: "run-2", flow_step: 0 });

    expect((await read()).tiles.flowStarts).toEqual({
      current: 1,
      previous: 1,
    });
  });

  it("keeps only the repository and the member asked for", async () => {
    await addTask("shop", "shop");
    await addTask("billing", "billing");
    await addOneOfEach({});
    await addOneOfEach({ repo: "billing" });
    await addOneOfEach({ memberId: SAM, at: PREVIOUS });

    await expect(tilesWithoutRuns({ repo: "shop" })).resolves.toEqual(
      Array.from({ length: 4 }, () => ({ current: 1, previous: 1 })),
    );
    await expect(tilesWithoutRuns({ member: SAM })).resolves.toEqual(
      Array.from({ length: 4 }, () => ({ current: 0, previous: 1 })),
    );
  });

  it("gives the uses of each UTC day, whoever called, personal skills left out", async () => {
    await addUse({ at: FIRST_DAY });
    await addUse(
      { at: new Date("2026-12-04T23:59:59.000Z") },
      { caller: "agent" },
    );
    await addUse({ at: new Date("2026-12-05T00:00:00.000Z") });
    await addUse({}, { level: "personal" });

    expect((await read()).perDay).toEqual([
      { day: "2026-12-04", uses: 2 },
      { day: "2026-12-05", uses: 1 },
      { day: "2026-12-06", uses: 0 },
      { day: "2026-12-07", uses: 0 },
      { day: "2026-12-08", uses: 0 },
      { day: "2026-12-09", uses: 0 },
      { day: "2026-12-10", uses: 0 },
    ]);
  });

  it("names the six most used skills", async () => {
    for (const skill of ["a", "b", "c", "d", "e", "f", "g"]) {
      await addUse({}, { skill });
    }
    await addUse({}, { skill: "g", level: "project" });
    await addUse({}, { skill: "g", level: "project" });

    expect((await read()).topSkills).toEqual([
      { skill: "g", level: "project", uses: 2 },
      ...["a", "b", "c", "d", "e"].map((skill) => ({
        skill,
        level: "organisation",
        uses: 1,
      })),
    ]);
  });

  it("shows the three latest frictions, with their task and member", async () => {
    await addTask("shop", "shop");
    const days = [6, 7, 8, 9];
    for (const day of days) {
      await addFriction(
        { at: new Date(Date.UTC(2026, 11, day)) },
        `friction-${day}`,
      );
    }

    const { latestFrictions } = await read();
    expect(latestFrictions.map(({ id }) => id)).toEqual([
      "friction-9",
      "friction-8",
      "friction-7",
    ]);
    expect(latestFrictions[0]).toEqual({
      id: "friction-9",
      sentence: "The test helper is undocumented.",
      taskTitle: "Work on shop",
      repo: "shop",
      memberId: ALEX,
      memberName: "Alex Martin",
      at: new Date("2026-12-09T00:00:00.000Z"),
    });
  });
});
