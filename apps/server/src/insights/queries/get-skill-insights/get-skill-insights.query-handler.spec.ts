import { randomUUIDv7 } from "node:crypto";

import { ClockService } from "@repo/core/modules/clock/clock.service";
import { FakeClockAdapter } from "@repo/core/test-utils/fake-adapters";
import { startPostgres } from "@repo/core/test-utils/postgres.container";
import { DatabaseMigrator } from "@repo/db/migrator/database-migrator";
import {
  POSTGRES_COLUMNS,
  type PostgresDatabase,
} from "@repo/db/postgres/postgres.database";
import { postgresMigrations } from "@repo/db/postgres/postgres.migrations";
import type { FlowStepStartTable } from "@repo/db/postgres/tables/flow-step-start.table";
import type { SkillUseTable } from "@repo/db/postgres/tables/skill-use.table";
import { ColumnConversionPlugin } from "@repo/db/table-columns/table-columns";
import type { StartedPostgreSqlContainer } from "@testcontainers/postgresql";
import { Kysely, PostgresDialect } from "kysely";
import { Pool } from "pg";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";

import type { AccountsService } from "~/accounts/accounts.service";
import { SkillUseFiguresRepository } from "~/skill-uses/database/skill-use-figures.repository";
import { FlowStartDomainService } from "~/skill-uses/domain/flow-start/flow-start.domain-service";
import { SkillUsesService } from "~/skill-uses/skill-uses.service";

import {
  GetSkillInsightsQuery,
  type GetSkillInsightsProps,
} from "./get-skill-insights.query";
import { GetSkillInsightsQueryHandler } from "./get-skill-insights.query-handler";
import type { GetSkillInsightsResponseDto } from "./get-skill-insights.response.dto";

const NOW = new Date("2026-12-10T15:42:00.000Z");
const ORGANIZATION = "org-1";
const ALEX = "member-alex";
const SAM = "member-sam";

let container: StartedPostgreSqlContainer;
let db: Kysely<PostgresDatabase>;

beforeAll(async () => {
  container = await startPostgres();
  const plain = new Kysely<PostgresDatabase>({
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
  await db.deleteFrom("skill_use").execute();
  await db.deleteFrom("flow_step_start").execute();
});

afterAll(async () => {
  await db?.destroy();
  await container?.stop();
});

async function addUses(...uses: Partial<SkillUseTable>[]): Promise<void> {
  await db
    .insertInto("skill_use")
    .values(
      uses.map((use) => ({
        id: randomUUIDv7(),
        org_id: ORGANIZATION,
        member_id: ALEX,
        at: NOW,
        skill: "acme:review",
        level: "organisation",
        caller: "person",
        flow: null,
        flow_level: null,
        flow_run: null,
        flow_step: null,
        flow_steps: null,
        repo: "shop",
        task_id: "task-1",
        session_id: "session-1",
        conversation_id: null,
        model: null,
        effort: null,
        created_at: NOW,
        ...use,
      })),
    )
    .execute();
}

async function addStepStarts(
  ...starts: Partial<FlowStepStartTable>[]
): Promise<void> {
  await db
    .insertInto("flow_step_start")
    .values(
      starts.map((start) => ({
        org_id: ORGANIZATION,
        id: randomUUIDv7(),
        member_id: ALEX,
        at: NOW,
        flow: "ship",
        flow_level: "project",
        flow_run: "run-1",
        task_id: "task-1",
        flow_step: 0,
        flow_steps: 3,
        repo: null,
        created_at: NOW,
        ...start,
      })),
    )
    .execute();
}

function step(
  flow_step: number,
  use: Partial<SkillUseTable>,
): Partial<SkillUseTable> {
  return {
    caller: "flow",
    flow: "ship",
    flow_level: "project",
    flow_run: "run-1",
    flow_step,
    flow_steps: 3,
    ...use,
  };
}

function read(
  props: Partial<GetSkillInsightsProps> = {},
): Promise<GetSkillInsightsResponseDto> {
  const accounts = {
    organizationId: () => ORGANIZATION,
  } as unknown as AccountsService;
  return new GetSkillInsightsQueryHandler(
    new ClockService(new FakeClockAdapter(NOW)),
    new SkillUsesService(
      new SkillUseFiguresRepository(db),
      new FlowStartDomainService(),
      accounts,
    ),
  ).execute(
    new GetSkillInsightsQuery({
      period: "30d",
      repo: null,
      member: null,
      level: null,
      caller: null,
      ...props,
    }),
  );
}

async function skillNames(
  props: Partial<GetSkillInsightsProps>,
): Promise<string[]> {
  return (await read(props)).skills.map(({ skill }) => skill);
}

describe("GetSkillInsightsQueryHandler", () => {
  it("counts each skill's uses, members and callers, the most used first", async () => {
    await addUses(
      { skill: "deploy", level: "project" },
      { caller: "person" },
      { caller: "flow", member_id: SAM },
      { caller: "agent" },
      { caller: "agent", org_id: "org-2" },
    );

    await expect(read()).resolves.toEqual({
      skills: [
        {
          skill: "acme:review",
          level: "organisation",
          uses: 3,
          members: 2,
          byPerson: 1,
          byFlow: 1,
          byAgent: 1,
        },
        {
          skill: "deploy",
          level: "project",
          uses: 1,
          members: 1,
          byPerson: 1,
          byFlow: 0,
          byAgent: 0,
        },
      ],
      flows: [],
    });
  });

  it("counts a caller it does not know in the uses only, and never a personal skill or an unknown level", async () => {
    await addUses(
      { caller: "scheduler" },
      { skill: "my-notes", level: "personal" },
      { skill: "theirs", level: "team" },
      step(0, { flow_level: "personal" }),
    );

    await expect(read()).resolves.toMatchObject({
      skills: [{ skill: "acme:review", uses: 2, byPerson: 0, byFlow: 1 }],
      flows: [],
    });
  });

  it("keeps only the period, the repository, the member, the level and the caller asked for", async () => {
    await addUses(
      { skill: "first-day", at: new Date("2026-12-04T00:00:00.000Z") },
      { skill: "day-before", at: new Date("2026-12-03T23:59:59.000Z") },
      { skill: "elsewhere", repo: "billing", level: "project" },
      { skill: "by-sam", member_id: SAM, caller: "agent" },
    );

    await expect(
      skillNames({ period: "7d", repo: "shop", member: ALEX }),
    ).resolves.toEqual(["first-day"]);
    await expect(skillNames({ level: "project" })).resolves.toEqual([
      "elsewhere",
    ]);
    await expect(skillNames({ caller: "agent" })).resolves.toEqual(["by-sam"]);
  });

  it("counts a flow's starts, members and starts that reached the last step", async () => {
    await addUses(
      step(0, { at: new Date("2026-12-09T09:00:00.000Z") }),
      step(1, {
        at: new Date("2026-12-09T10:00:00.000Z"),
        flow_run: "session-2",
      }),
      step(2, {
        at: new Date("2026-12-09T11:00:00.000Z"),
        flow_run: "session-3",
      }),
      step(0, { flow_run: "run-2", member_id: SAM, task_id: "task-2" }),
      step(0, { flow: "fix", flow_run: "run-3", flow_steps: null }),
    );

    expect((await read()).flows).toEqual([
      { flow: "ship", steps: 3, starts: 2, members: 2, reachedLast: 1 },
      { flow: "fix", steps: null, starts: 1, members: 1, reachedLast: 1 },
    ]);
    expect((await read({ member: SAM })).flows).toEqual([
      { flow: "ship", steps: 3, starts: 1, members: 1, reachedLast: 0 },
    ]);
    expect((await read({ repo: "billing" })).flows).toEqual([]);
    expect((await read({ level: "organisation" })).flows).toEqual([]);
    expect((await read({ caller: "person" })).flows).toHaveLength(2);
  });

  it("says how many steps a flow has as its latest run told it", async () => {
    await addUses(
      step(0, { at: new Date("2026-12-08T09:00:00.000Z"), flow_steps: 3 }),
      step(0, {
        at: new Date("2026-12-09T09:00:00.000Z"),
        flow_run: "run-2",
        flow_steps: 4,
      }),
      step(0, { flow_run: "run-3", flow_steps: null }),
    );

    expect((await read()).flows).toMatchObject([{ flow: "ship", steps: 4 }]);
  });

  it("takes the highest step ever seen of a flow as its last one when the app did not say how many it has, even before the period, and apart from a same name in another repository", async () => {
    const unknown = { flow_steps: null };
    await addUses(
      step(1, {
        ...unknown,
        at: new Date("2026-06-01T09:00:00.000Z"),
        task_id: "old",
      }),
      step(4, {
        ...unknown,
        at: new Date("2026-06-01T09:00:00.000Z"),
        task_id: "old",
        repo: "billing",
      }),
      step(0, unknown),
      step(0, { ...unknown, flow_run: "run-2", task_id: "task-2" }),
      step(1, {
        ...unknown,
        task_id: "task-2",
        at: new Date("2026-12-10T15:50:00.000Z"),
      }),
    );

    expect((await read({ period: "7d" })).flows).toEqual([
      { flow: "ship", steps: null, starts: 2, members: 1, reachedLast: 1 },
    ]);
  });

  it("reads a use no step was told of as part of no run", async () => {
    await addUses(step(0, { flow_step: null }), step(0, { flow_run: null }));

    expect((await read()).flows).toEqual([]);
  });

  it("counts a run from the steps its app said it started, finished once its last flow step started, even with no skill used", async () => {
    await addStepStarts(
      { at: new Date("2026-12-09T09:00:00.000Z") },
      { at: new Date("2026-12-09T10:00:00.000Z"), flow_step: 1, repo: "shop" },
      { at: new Date("2026-12-09T11:00:00.000Z"), flow_step: 2, repo: "shop" },
      { flow_run: "run-2", member_id: SAM, task_id: "task-2", repo: "shop" },
      { flow_run: "run-3", task_id: "task-3", repo: "billing" },
      { flow_run: "run-4", flow_level: "organisation", repo: "shop" },
    );
    await addUses(step(1, { flow_run: "run-2", task_id: "task-2" }));

    expect((await read({ repo: "shop", level: "project" })).flows).toEqual([
      { flow: "ship", steps: 3, starts: 2, members: 2, reachedLast: 1 },
    ]);
    expect((await read({ level: "organisation" })).flows).toEqual([
      { flow: "ship", steps: 3, starts: 1, members: 1, reachedLast: 0 },
    ]);
  });
});
