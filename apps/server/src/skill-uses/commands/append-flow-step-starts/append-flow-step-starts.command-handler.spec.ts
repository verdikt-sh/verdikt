import { ClockService } from "@repo/core/modules/clock/clock.service";
import { FakeClockAdapter } from "@repo/core/test-utils/fake-adapters";
import { startPostgres } from "@repo/core/test-utils/postgres.container";
import { DatabaseMigrator } from "@repo/db/migrator/database-migrator";
import { postgresMigrations } from "@repo/db/postgres/postgres.migrations";
import type { StartedPostgreSqlContainer } from "@testcontainers/postgresql";
import { Kysely, PostgresDialect, sql } from "kysely";
import { Pool } from "pg";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";

import type { AccountsService } from "~/accounts/accounts.service";
import { FlowStepStartRepository } from "~/skill-uses/database/flow-step-start.repository";
import type { SkillUsesTables } from "~/skill-uses/database/skill-uses.tables";
import { PersonalFlowStepStartException } from "~/skill-uses/domain/skill-uses.exceptions";

import { AppendFlowStepStartsCommand } from "./append-flow-step-starts.command";
import { AppendFlowStepStartsCommandHandler } from "./append-flow-step-starts.command-handler";

const ORGANIZATION = "0195f0c4-5b7a-7000-8000-000000000001";
const AT = new Date("2026-12-06T09:30:00.000Z");

let container: StartedPostgreSqlContainer;
let db: Kysely<SkillUsesTables>;

beforeAll(async () => {
  container = await startPostgres();
  db = new Kysely<SkillUsesTables>({
    dialect: new PostgresDialect({
      pool: new Pool({ connectionString: container.getConnectionUri() }),
    }),
  });
  await new DatabaseMigrator(db, postgresMigrations).migrateToLatest();
});

afterEach(async () => {
  await sql`delete from flow_step_start`.execute(db);
});

afterAll(async () => {
  await db?.destroy();
  await container?.stop();
});

function handler(
  clock: FakeClockAdapter,
  { keeps = true } = {},
): AppendFlowStepStartsCommandHandler {
  return new AppendFlowStepStartsCommandHandler(
    new FlowStepStartRepository(db),
    { organizationId: () => ORGANIZATION } as unknown as AccountsService,
    new ClockService(clock),
    { keeps: () => Promise.resolve(keeps) },
  );
}

function command(
  ids: string[],
  flowLevel = "project",
): AppendFlowStepStartsCommand {
  return new AppendFlowStepStartsCommand({
    memberId: "member-1",
    starts: ids.map((id) => ({
      id,
      at: AT,
      flow: "ship",
      flowLevel,
      run: "run-1",
      task: "task-1",
      step: 0,
      steps: 2,
      repo: null,
    })),
  });
}

describe("AppendFlowStepStartsCommandHandler", () => {
  it("accepts the flow step starts without keeping any when the organisation keeps no skill uses", async () => {
    await expect(
      handler(new FakeClockAdapter(), { keeps: false }).execute(
        command(["start-1"]),
      ),
    ).resolves.toEqual({ stored: 0 });
    await expect(
      db.selectFrom("flow_step_start").select("id").execute(),
    ).resolves.toEqual([]);
  });

  it("keeps the flow step starts under the server's organisation and the sending member, and answers how many were new", async () => {
    const clock = new FakeClockAdapter();
    const append = handler(clock);
    await append.execute(command(["start-1"]));

    await expect(
      append.execute(command(["start-1", "start-2"])),
    ).resolves.toEqual({ stored: 1 });
    await expect(
      db
        .selectFrom("flow_step_start")
        .select(["org_id", "member_id", "created_at"])
        .orderBy("id")
        .execute(),
    ).resolves.toEqual([
      { org_id: ORGANIZATION, member_id: "member-1", created_at: clock.now() },
      { org_id: ORGANIZATION, member_id: "member-1", created_at: clock.now() },
    ]);
  });

  it("refuses the flow step start of a personal flow", async () => {
    await expect(
      handler(new FakeClockAdapter()).execute(command(["start-1"], "personal")),
    ).rejects.toThrow(PersonalFlowStepStartException);
  });
});
