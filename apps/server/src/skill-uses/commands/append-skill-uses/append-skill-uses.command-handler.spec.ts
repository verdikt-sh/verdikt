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
import { SkillUseRepository } from "~/skill-uses/database/skill-use.repository";
import type { SkillUsesTables } from "~/skill-uses/database/skill-uses.tables";

import { AppendSkillUsesCommand } from "./append-skill-uses.command";
import { AppendSkillUsesCommandHandler } from "./append-skill-uses.command-handler";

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
  await sql`delete from skill_use`.execute(db);
});

afterAll(async () => {
  await db?.destroy();
  await container?.stop();
});

function handler(
  clock: FakeClockAdapter,
  { keeps = true } = {},
): AppendSkillUsesCommandHandler {
  return new AppendSkillUsesCommandHandler(
    new SkillUseRepository(db),
    { organizationId: () => ORGANIZATION } as unknown as AccountsService,
    new ClockService(clock),
    { keeps: () => Promise.resolve(keeps) },
  );
}

function command(ids: string[]): AppendSkillUsesCommand {
  return new AppendSkillUsesCommand({
    memberId: "member-1",
    uses: ids.map((id) => ({
      id,
      at: AT,
      skill: "acme:review",
      level: "project",
      caller: "person",
      flow: null,
      flowLevel: null,
      flowRun: null,
      flowStep: null,
      flowSteps: null,
      repo: null,
      task: "task-1",
      session: "session-1",
      conversation: null,
      model: null,
      effort: null,
    })),
  });
}

describe("AppendSkillUsesCommandHandler", () => {
  it("accepts the skill uses without keeping any when the organisation keeps none", async () => {
    await expect(
      handler(new FakeClockAdapter(), { keeps: false }).execute(
        command(["use-1"]),
      ),
    ).resolves.toEqual({ stored: 0 });
    await expect(
      db.selectFrom("skill_use").select("id").execute(),
    ).resolves.toEqual([]);
  });

  it("keeps the skill uses under the server's organisation and the sending member, stamped with when they arrived", async () => {
    const clock = new FakeClockAdapter();

    await expect(
      handler(clock).execute(command(["use-1", "use-2"])),
    ).resolves.toEqual({ stored: 2 });

    await expect(
      db
        .selectFrom("skill_use")
        .select(["org_id", "member_id", "created_at"])
        .orderBy("id")
        .execute(),
    ).resolves.toEqual([
      { org_id: ORGANIZATION, member_id: "member-1", created_at: clock.now() },
      { org_id: ORGANIZATION, member_id: "member-1", created_at: clock.now() },
    ]);
  });

  it("answers how many skill uses were new", async () => {
    const append = handler(new FakeClockAdapter());
    await append.execute(command(["use-1"]));

    await expect(append.execute(command(["use-1", "use-2"]))).resolves.toEqual({
      stored: 1,
    });
  });
});
