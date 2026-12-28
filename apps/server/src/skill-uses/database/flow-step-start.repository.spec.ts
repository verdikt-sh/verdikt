import { startPostgres } from "@repo/core/test-utils/postgres.container";
import { DatabaseMigrator } from "@repo/db/migrator/database-migrator";
import { postgresMigrations } from "@repo/db/postgres/postgres.migrations";
import type { StartedPostgreSqlContainer } from "@testcontainers/postgresql";
import { Kysely, PostgresDialect, sql } from "kysely";
import { Pool } from "pg";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";

import { FlowStepStartRepository } from "./flow-step-start.repository";
import type { ReceivedFlowStepStart } from "./flow-step-start.repository.port";
import type { SkillUsesTables } from "./skill-uses.tables";

const ORGANIZATION = "0195f0c4-5b7a-7000-8000-000000000001";
const OTHER_ORGANIZATION = "0195f0c4-5b7a-7000-8000-000000000002";
const AT = new Date("2026-12-06T09:30:00.000Z");
const RECEIVED_AT = new Date("2026-12-06T09:31:00.000Z");

let container: StartedPostgreSqlContainer;
let db: Kysely<SkillUsesTables>;
let repository: FlowStepStartRepository;

beforeAll(async () => {
  container = await startPostgres();
  db = new Kysely<SkillUsesTables>({
    dialect: new PostgresDialect({
      pool: new Pool({ connectionString: container.getConnectionUri() }),
    }),
  });
  await new DatabaseMigrator(db, postgresMigrations).migrateToLatest();
  repository = new FlowStepStartRepository(db);
});

afterEach(async () => {
  await sql`delete from flow_step_start`.execute(db);
});

afterAll(async () => {
  await db?.destroy();
  await container?.stop();
});

function start(
  id: string,
  overrides: Partial<ReceivedFlowStepStart> = {},
): ReceivedFlowStepStart {
  return {
    id,
    at: AT,
    flow: "ship",
    flowLevel: "project",
    run: "run-1",
    task: "task-1",
    step: 1,
    steps: 3,
    repo: "verdikt",
    ...overrides,
  };
}

const KEPT = {
  organizationId: ORGANIZATION,
  memberId: "member-1",
  at: RECEIVED_AT,
};

describe("FlowStepStartRepository", () => {
  it("keeps each flow step start with its member, its organisation and when it was received", async () => {
    await expect(
      repository.insertMany({ ...KEPT, starts: [start("start-1")] }),
    ).resolves.toBe(1);

    await expect(
      db.selectFrom("flow_step_start").selectAll().execute(),
    ).resolves.toEqual([
      {
        org_id: ORGANIZATION,
        id: "start-1",
        member_id: "member-1",
        at: AT,
        flow: "ship",
        flow_level: "project",
        flow_run: "run-1",
        task_id: "task-1",
        flow_step: 1,
        flow_steps: 3,
        repo: "verdikt",
        created_at: RECEIVED_AT,
      },
    ]);
  });

  it("counts only the flow step starts it did not have yet, once per organisation", async () => {
    await repository.insertMany({ ...KEPT, starts: [start("start-1")] });

    await expect(
      repository.insertMany({
        ...KEPT,
        starts: [start("start-1"), start("start-2")],
      }),
    ).resolves.toBe(1);
    await expect(
      repository.insertMany({
        ...KEPT,
        organizationId: OTHER_ORGANIZATION,
        starts: [start("start-1")],
      }),
    ).resolves.toBe(1);
  });

  it("does not touch the database for an empty batch", async () => {
    await expect(repository.insertMany({ ...KEPT, starts: [] })).resolves.toBe(
      0,
    );
  });
});
