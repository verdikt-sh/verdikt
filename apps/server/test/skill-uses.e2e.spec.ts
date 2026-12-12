import { randomUUIDv7 } from "node:crypto";

import type { NestExpressApplication } from "@nestjs/platform-express";
import { startPostgres } from "@repo/core/test-utils/postgres.container";
import type { SharedSkillUse } from "@repo/server-contract/shared-skill-use";
import type { StartedPostgreSqlContainer } from "@testcontainers/postgresql";
import { Kysely, PostgresDialect } from "kysely";
import { Pool } from "pg";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import type { SkillUsesTables } from "~/skill-uses/database/skill-uses.tables";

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

function skillUse(overrides: Partial<SharedSkillUse> = {}): SharedSkillUse {
  return {
    id: randomUUIDv7(),
    at: "2026-12-06T09:30:00.000Z",
    skill: "acme:review",
    level: "organisation",
    caller: "flow",
    flow: "ship",
    flowLevel: "project",
    flowRun: randomUUIDv7(),
    flowStep: 2,
    flowSteps: 4,
    repo: "verdikt",
    task: randomUUIDv7(),
    session: randomUUIDv7(),
    conversation: randomUUIDv7(),
    model: "opus",
    effort: "high",
    ...overrides,
  };
}

describe("skill uses sent to the server by members, and kept", () => {
  let container: StartedPostgreSqlContainer;
  let db: Kysely<SkillUsesTables>;
  let app: NestExpressApplication;
  let baseUrl: string;
  let alex: Joined;

  beforeAll(async () => {
    container = await startPostgres();
    useServerEnvironment(container.getConnectionUri());
    ({ app, baseUrl } = await startServer());
    const fixtures = new AccountsFixtures(container.getConnectionUri());
    const { sessionToken } = await fixtures.signUpOwner(serverClient(baseUrl));
    const owner: ServerClient = serverClient(baseUrl, sessionToken);
    alex = await join({ baseUrl, owner, email: "alex.martin@example.com" });
    db = new Kysely<SkillUsesTables>({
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

  it("announces that it keeps skill uses", async () => {
    await expect(alex.client.compatibility.get()).resolves.toMatchObject({
      features: expect.arrayContaining(["skill-uses"]),
    });
  });

  it("keeps each skill use of a member under that member, once, however often it is sent", async () => {
    const flowUse = skillUse();
    const typed = skillUse({
      level: "project",
      caller: "person",
      flow: null,
      flowLevel: null,
      flowRun: null,
      flowStep: null,
      flowSteps: null,
      repo: null,
      conversation: null,
      model: null,
      effort: null,
    });

    await expect(
      alex.client.skillUses.append({ uses: [flowUse, typed] }),
    ).resolves.toEqual({ stored: 2 });
    await expect(
      alex.client.skillUses.append({ uses: [flowUse, typed] }),
    ).resolves.toEqual({ stored: 0 });

    const rows = await db
      .selectFrom("skill_use")
      .selectAll()
      .where("id", "in", [flowUse.id, typed.id])
      .orderBy("caller")
      .execute();
    expect(
      rows.map(({ org_id, created_at, ...row }) => ({
        ...row,
        org: typeof org_id,
        created: created_at instanceof Date,
      })),
    ).toEqual(
      [flowUse, typed].map((use) => ({
        id: use.id,
        member_id: alex.memberId,
        at: new Date(use.at),
        skill: use.skill,
        level: use.level,
        caller: use.caller,
        flow: use.flow,
        flow_level: use.flowLevel,
        flow_run: use.flowRun,
        flow_step: use.flowStep,
        flow_steps: use.flowSteps,
        repo: use.repo,
        task_id: use.task,
        session_id: use.session,
        conversation_id: use.conversation,
        model: use.model,
        effort: use.effort,
        org: "string",
        created: true,
      })),
    );
  });

  it("keeps a skill use of an app that does not say how many steps its flow has", async () => {
    const { flowSteps: _, ...before } = skillUse();

    await expect(
      alex.client.skillUses.append({ uses: [before] }),
    ).resolves.toEqual({ stored: 1 });
    await expect(
      db
        .selectFrom("skill_use")
        .select("flow_steps")
        .where("id", "=", before.id)
        .execute(),
    ).resolves.toEqual([{ flow_steps: null }]);
  });

  it("stores nothing from an empty batch", async () => {
    await expect(alex.client.skillUses.append({ uses: [] })).resolves.toEqual({
      stored: 0,
    });
  });

  it("refuses skill uses from someone signed out", async () => {
    await expect(
      serverClient(baseUrl).skillUses.append({ uses: [skillUse()] }),
    ).rejects.toMatchObject({ code: "AUTH.UNAUTHORIZED", status: 401 });
  });

  it("refuses a batch of more than 500 skill uses, and keeps none of it", async () => {
    const uses = Array.from({ length: 501 }, () => skillUse());

    await expect(alex.client.skillUses.append({ uses })).rejects.toMatchObject({
      status: 400,
    });
    await expect(
      db
        .selectFrom("skill_use")
        .select("id")
        .where("id", "=", uses[0]?.id ?? "")
        .execute(),
    ).resolves.toEqual([]);
  });

  it("keeps a level or a caller a newer app sends, as it came", async () => {
    const newer = skillUse({
      level: "team",
      caller: "scheduler",
      flowLevel: "team",
    });

    await expect(
      alex.client.skillUses.append({ uses: [newer] }),
    ).resolves.toEqual({ stored: 1 });
    await expect(
      db
        .selectFrom("skill_use")
        .select(["level", "caller", "flow_level"])
        .where("id", "=", newer.id)
        .execute(),
    ).resolves.toEqual([
      { level: "team", caller: "scheduler", flow_level: "team" },
    ]);
  });

  it("refuses a level longer than a word, and keeps none of the batch", async () => {
    const fine = skillUse();

    await expect(
      alex.client.skillUses.append({
        uses: [fine, skillUse({ level: "x".repeat(65) })],
      }),
    ).rejects.toMatchObject({ status: 400 });
    await expect(
      db
        .selectFrom("skill_use")
        .select("id")
        .where("id", "=", fine.id)
        .execute(),
    ).resolves.toEqual([]);
  });

  it.each([
    { field: "level", personal: { level: "personal" } },
    { field: "flow level", personal: { flowLevel: "personal" } },
  ])(
    "refuses a skill use whose $field is personal, and keeps none of the batch",
    async ({ personal }) => {
      const fine = skillUse();

      await expect(
        alex.client.skillUses.append({ uses: [fine, skillUse(personal)] }),
      ).rejects.toMatchObject({ code: "SKILL_USES.PERSONAL", status: 400 });
      await expect(
        db
          .selectFrom("skill_use")
          .select("id")
          .where("id", "=", fine.id)
          .execute(),
      ).resolves.toEqual([]);
    },
  );
});
