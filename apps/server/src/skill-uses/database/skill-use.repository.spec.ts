import { startPostgres } from "@repo/core/test-utils/postgres.container";
import { DatabaseMigrator } from "@repo/db/migrator/database-migrator";
import { postgresMigrations } from "@repo/db/postgres/postgres.migrations";
import type { StartedPostgreSqlContainer } from "@testcontainers/postgresql";
import { Kysely, PostgresDialect, sql } from "kysely";
import { Pool } from "pg";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";

import { SkillUseRepository } from "./skill-use.repository";
import type { ReceivedSkillUse } from "./skill-use.repository.port";
import type { SkillUsesTables } from "./skill-uses.tables";

const ORGANIZATION = "0195f0c4-5b7a-7000-8000-000000000001";
const OTHER_ORGANIZATION = "0195f0c4-5b7a-7000-8000-000000000002";
const AT = new Date("2026-12-06T09:30:00.000Z");
const RECEIVED_AT = new Date("2026-12-06T09:31:00.000Z");

let container: StartedPostgreSqlContainer;
let db: Kysely<SkillUsesTables>;
let repository: SkillUseRepository;

beforeAll(async () => {
  container = await startPostgres();
  db = new Kysely<SkillUsesTables>({
    dialect: new PostgresDialect({
      pool: new Pool({ connectionString: container.getConnectionUri() }),
    }),
  });
  await new DatabaseMigrator(db, postgresMigrations).migrateToLatest();
  repository = new SkillUseRepository(db);
});

afterEach(async () => {
  await sql`delete from skill_use`.execute(db);
});

afterAll(async () => {
  await db?.destroy();
  await container?.stop();
});

function use(
  id: string,
  overrides: Partial<ReceivedSkillUse> = {},
): ReceivedSkillUse {
  return {
    id,
    at: AT,
    skill: "acme:review",
    level: "organisation",
    caller: "agent",
    flow: null,
    flowLevel: null,
    flowRun: null,
    flowStep: null,
    flowSteps: null,
    repo: "verdikt",
    task: "task-1",
    session: "session-1",
    conversation: "conversation-1",
    model: "opus",
    effort: null,
    ...overrides,
  };
}

describe("SkillUseRepository", () => {
  it("keeps each skill use with its member, its organisation and when it was received", async () => {
    await expect(
      repository.insertMany({
        organizationId: ORGANIZATION,
        memberId: "member-1",
        uses: [
          use("use-1", {
            flow: "ship",
            flowLevel: "project",
            flowRun: "run-1",
            flowStep: 0,
            flowSteps: 3,
          }),
        ],
        at: RECEIVED_AT,
      }),
    ).resolves.toBe(1);

    await expect(
      db.selectFrom("skill_use").selectAll().execute(),
    ).resolves.toEqual([
      {
        org_id: ORGANIZATION,
        id: "use-1",
        member_id: "member-1",
        at: AT,
        skill: "acme:review",
        level: "organisation",
        caller: "agent",
        flow: "ship",
        flow_level: "project",
        flow_run: "run-1",
        flow_step: 0,
        flow_steps: 3,
        repo: "verdikt",
        task_id: "task-1",
        session_id: "session-1",
        conversation_id: "conversation-1",
        model: "opus",
        effort: null,
        created_at: RECEIVED_AT,
      },
    ]);
  });

  it("counts only the skill uses it did not have yet, so that a batch sent again adds nothing", async () => {
    const kept = {
      organizationId: ORGANIZATION,
      memberId: "member-1",
      at: RECEIVED_AT,
    };
    await repository.insertMany({ ...kept, uses: [use("use-1")] });

    await expect(
      repository.insertMany({ ...kept, uses: [use("use-1"), use("use-2")] }),
    ).resolves.toBe(1);
    await expect(
      db.selectFrom("skill_use").select("id").orderBy("id").execute(),
    ).resolves.toEqual([{ id: "use-1" }, { id: "use-2" }]);
  });

  it("keeps the same id once per organisation", async () => {
    await repository.insertMany({
      organizationId: ORGANIZATION,
      memberId: "member-1",
      uses: [use("use-1")],
      at: RECEIVED_AT,
    });

    await expect(
      repository.insertMany({
        organizationId: OTHER_ORGANIZATION,
        memberId: "member-1",
        uses: [use("use-1")],
        at: RECEIVED_AT,
      }),
    ).resolves.toBe(1);
  });

  it("does not touch the database for an empty batch", async () => {
    await expect(
      repository.insertMany({
        organizationId: ORGANIZATION,
        memberId: "member-1",
        uses: [],
        at: RECEIVED_AT,
      }),
    ).resolves.toBe(0);
  });
});
