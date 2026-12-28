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
import { FrictionRepository } from "~/frictions/database/friction.repository";
import type { FrictionsTables } from "~/frictions/database/frictions.tables";

import {
  ReportFrictionsCommand,
  type ReportedFrictionProps,
} from "./report-frictions.command";
import { ReportFrictionsCommandHandler } from "./report-frictions.command-handler";

const ORGANIZATION = "0195f0c4-5b7a-7000-8000-000000000001";
const ALEX = "0195f0c4-5b7a-7000-8000-0000000000a1";
const SAM = "0195f0c4-5b7a-7000-8000-0000000000a2";
const RECEIVED_AT = new Date("2026-12-05T10:00:00.000Z");
const REPORTED_AT = new Date("2026-12-05T09:30:00.000Z");

let container: StartedPostgreSqlContainer;
let db: Kysely<FrictionsTables>;

beforeAll(async () => {
  container = await startPostgres();
  db = new Kysely<FrictionsTables>({
    dialect: new PostgresDialect({
      pool: new Pool({ connectionString: container.getConnectionUri() }),
    }),
  });
  await new DatabaseMigrator(db, postgresMigrations).migrateToLatest();
});

afterEach(async () => {
  await sql`delete from friction`.execute(db);
});

afterAll(async () => {
  await db?.destroy();
  await container?.stop();
});

function handler({ keeps = true } = {}): ReportFrictionsCommandHandler {
  return new ReportFrictionsCommandHandler(
    new FrictionRepository(db),
    { organizationId: () => ORGANIZATION } as unknown as AccountsService,
    new ClockService(new FakeClockAdapter(RECEIVED_AT)),
    { keeps: () => Promise.resolve(keeps) },
  );
}

function friction(id: string, sentence: string): ReportedFrictionProps {
  return {
    id,
    reportedAt: REPORTED_AT,
    sentence,
    taskId: "task-1",
    sessionId: "session-1",
    repoName: "billing",
    repoRemote: null,
    model: "claude-opus-4-1",
    claudeCodeVersion: "2.1.120",
    agent: "claude",
    agentVersion: "2.1.120",
  };
}

const FIRST = friction(
  "0195f0c4-5b7a-7000-8000-0000000000f1",
  "The test helper is undocumented.",
);
const SECOND = friction(
  "0195f0c4-5b7a-7000-8000-0000000000f2",
  "The lint rule blocks a header.",
);

describe("reporting frictions", () => {
  it("accepts the frictions without keeping any when the organisation keeps none", async () => {
    await expect(
      handler({ keeps: false }).execute(
        new ReportFrictionsCommand({ memberId: ALEX, frictions: [FIRST] }),
      ),
    ).resolves.toEqual({ stored: 0 });
    await expect(
      db.selectFrom("friction").select("id").execute(),
    ).resolves.toEqual([]);
  });

  it("stores each friction under the organisation and the member, received now", async () => {
    await expect(
      handler().execute(
        new ReportFrictionsCommand({
          memberId: ALEX,
          frictions: [FIRST, SECOND],
        }),
      ),
    ).resolves.toEqual({ stored: 2 });

    await expect(
      db
        .selectFrom("friction")
        .select(["member_id", "id", "org_id", "sentence", "received_at"])
        .orderBy("id")
        .execute(),
    ).resolves.toEqual([
      {
        member_id: ALEX,
        id: FIRST.id,
        org_id: ORGANIZATION,
        sentence: "The test helper is undocumented.",
        received_at: RECEIVED_AT,
      },
      {
        member_id: ALEX,
        id: SECOND.id,
        org_id: ORGANIZATION,
        sentence: "The lint rule blocks a header.",
        received_at: RECEIVED_AT,
      },
    ]);
  });

  it("counts only the frictions it did not hold yet for that member", async () => {
    await handler().execute(
      new ReportFrictionsCommand({ memberId: ALEX, frictions: [FIRST] }),
    );

    await expect(
      handler().execute(
        new ReportFrictionsCommand({
          memberId: ALEX,
          frictions: [FIRST, SECOND],
        }),
      ),
    ).resolves.toEqual({ stored: 1 });
    await expect(
      handler().execute(
        new ReportFrictionsCommand({ memberId: SAM, frictions: [FIRST] }),
      ),
    ).resolves.toEqual({ stored: 1 });
  });

  it("stores a friction sent twice in the same report once", async () => {
    await expect(
      handler().execute(
        new ReportFrictionsCommand({
          memberId: ALEX,
          frictions: [FIRST, FIRST],
        }),
      ),
    ).resolves.toEqual({ stored: 1 });
  });
});
