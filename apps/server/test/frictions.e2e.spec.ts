import { randomUUIDv7 } from "node:crypto";

import type { NestExpressApplication } from "@nestjs/platform-express";
import { startPostgres } from "@repo/core/test-utils/postgres.container";
import type { ReportedFriction } from "@repo/server-contract/frictions.contract";
import type { StartedPostgreSqlContainer } from "@testcontainers/postgresql";
import { Kysely, PostgresDialect } from "kysely";
import { Pool } from "pg";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import type { FrictionsTables } from "~/frictions/database/frictions.tables";

import { AccountsFixtures, type Joined, join } from "./accounts-fixtures";
import {
  type ServerClient,
  serverClient,
  useServerEnvironment,
} from "./server-under-test";

async function startServer(): Promise<{
  app: NestExpressApplication;
  baseUrl: string;
}> {
  vi.resetModules();
  const { createApp } = await import("~/app.factory");
  const { StartupService } = await import("~/startup/startup.service");
  const app = await createApp();
  await app.listen(0, "127.0.0.1");
  await app.get(StartupService).run();
  return { app, baseUrl: await app.getUrl() };
}

function frictionOf(sentence: string): ReportedFriction {
  return {
    id: randomUUIDv7(),
    reportedAt: "2026-12-05T09:30:00.000Z",
    sentence,
    taskId: randomUUIDv7(),
    sessionId: randomUUIDv7(),
    repo: {
      name: "billing",
      remote: "git@github.com:northwind/billing.git",
    },
    model: "claude-opus-4-1",
    claudeCodeVersion: "2.1.120",
    agent: "claude",
    agentVersion: "2.1.120",
  };
}

describe("frictions a member's agents reported, kept by the server and read by no one", () => {
  let container: StartedPostgreSqlContainer;
  let db: Kysely<FrictionsTables>;
  let app: NestExpressApplication;
  let baseUrl: string;
  let owner: ServerClient;
  let organizationId: string;
  let alex: Joined;

  beforeAll(async () => {
    container = await startPostgres();
    useServerEnvironment(container.getConnectionUri());
    ({ app, baseUrl } = await startServer());
    const fixtures = new AccountsFixtures(container.getConnectionUri());
    const { sessionToken } = await fixtures.signUpOwner(serverClient(baseUrl));
    owner = serverClient(baseUrl, sessionToken);
    organizationId = (await owner.account.me()).organization.id ?? "";
    alex = await join({ baseUrl, owner, email: "alex.martin@example.com" });
    db = new Kysely<FrictionsTables>({
      dialect: new PostgresDialect({
        pool: new Pool({ connectionString: container.getConnectionUri() }),
      }),
    });
  });

  afterAll(async () => {
    await db?.destroy();
    await app?.close();
    await container?.stop();
  });

  it("keeps each friction of a report under the organisation and the member who sent it, with its agent when the app sends one", async () => {
    const first = frictionOf("`pnpm test:one` is not in the README.");
    const second = {
      ...frictionOf("The lint rule no-comments blocks a license header."),
      repo: { name: "scratch", remote: null },
      claudeCodeVersion: null,
      agent: undefined,
      agentVersion: undefined,
    };

    await expect(
      alex.client.frictions.report({ frictions: [first, second] }),
    ).resolves.toEqual({ stored: 2 });

    const rows = await db
      .selectFrom("friction")
      .selectAll()
      .where("id", "in", [first.id, second.id])
      .orderBy("repo_name")
      .execute();
    expect(rows).toEqual([
      {
        member_id: alex.memberId,
        id: first.id,
        org_id: organizationId,
        task_id: first.taskId,
        session_id: first.sessionId,
        repo_name: "billing",
        repo_remote: "git@github.com:northwind/billing.git",
        sentence: "`pnpm test:one` is not in the README.",
        model: "claude-opus-4-1",
        claude_code_version: "2.1.120",
        agent: "claude",
        agent_version: "2.1.120",
        reported_at: new Date("2026-12-05T09:30:00.000Z"),
        received_at: expect.any(Date),
      },
      {
        member_id: alex.memberId,
        id: second.id,
        org_id: organizationId,
        task_id: second.taskId,
        session_id: second.sessionId,
        repo_name: "scratch",
        repo_remote: null,
        sentence: "The lint rule no-comments blocks a license header.",
        model: "claude-opus-4-1",
        claude_code_version: null,
        agent: null,
        agent_version: null,
        reported_at: new Date("2026-12-05T09:30:00.000Z"),
        received_at: expect.any(Date),
      },
    ]);
  });

  it("stores nothing twice when a report is sent again, and counts only what is new", async () => {
    const kept = frictionOf("The e2e helper waits on a fixed delay.");
    await alex.client.frictions.report({ frictions: [kept] });
    const fresh = frictionOf("`.verdikt` scripts are not documented.");

    await expect(
      alex.client.frictions.report({ frictions: [kept, fresh] }),
    ).resolves.toEqual({ stored: 1 });
    await expect(
      alex.client.frictions.report({ frictions: [kept, fresh] }),
    ).resolves.toEqual({ stored: 0 });
    await expect(
      db
        .selectFrom("friction")
        .select("id")
        .where("id", "in", [kept.id, fresh.id])
        .execute(),
    ).resolves.toHaveLength(2);
  });

  it("keeps the same friction id from two members as two frictions", async () => {
    const shared = frictionOf("The migration list must stay contiguous.");

    await expect(
      alex.client.frictions.report({ frictions: [shared] }),
    ).resolves.toEqual({ stored: 1 });
    await expect(
      owner.frictions.report({ frictions: [shared] }),
    ).resolves.toEqual({ stored: 1 });
  });

  it("refuses an empty report, a report of more than 100 and a sentence longer than 1000 characters", async () => {
    const tooMany = Array.from({ length: 101 }, () =>
      frictionOf("One more friction."),
    );

    for (const frictions of [
      [],
      tooMany,
      [frictionOf("x".repeat(1001))],
      [frictionOf("")],
    ]) {
      await expect(
        alex.client.frictions.report({ frictions }),
      ).rejects.toMatchObject({ status: 400 });
    }
  });

  it("refuses a report from someone signed out", async () => {
    await expect(
      serverClient(baseUrl).frictions.report({
        frictions: [frictionOf("Signed out.")],
      }),
    ).rejects.toMatchObject({ code: "AUTH.UNAUTHORIZED", status: 401 });
  });
});
