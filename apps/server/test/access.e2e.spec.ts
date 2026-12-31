import type { NestExpressApplication } from "@nestjs/platform-express";
import { isContractProcedure } from "@orpc/contract";
import { startPostgres } from "@repo/core/test-utils/postgres.container";
import type { AccessMeta } from "@repo/server-contract/access";
import { serverContract } from "@repo/server-contract/index";
import {
  SIGN_IN_INVALID_EMAIL_CODE,
  SIGN_IN_REFUSED_CODE,
} from "@repo/server-contract/sign-in";
import type { StartedPostgreSqlContainer } from "@testcontainers/postgresql";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import {
  AccountsFixtures,
  OWNER_EMAIL,
  PASSWORD,
  signIn,
  tokenOf,
} from "./accounts-fixtures";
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

describe("who may call what on the server", () => {
  let container: StartedPostgreSqlContainer;
  let app: NestExpressApplication;
  let baseUrl: string;
  let fixtures: AccountsFixtures;
  let anonymous: ServerClient;
  let owner: ServerClient;

  async function join(email: string): Promise<{
    client: ServerClient;
    memberId: string;
  }> {
    const link = await owner.links.createInvitation({ email });
    const accepted = await anonymous.links.accept({
      token: tokenOf(link.url),
      password: PASSWORD,
      deviceName: "Mac",
      appVersion: "0.1.0",
    });
    return {
      client: serverClient(baseUrl, accepted.sessionToken),
      memberId: accepted.member.id,
    };
  }

  beforeAll(async () => {
    container = await startPostgres();
    useServerEnvironment(container.getConnectionUri());
    ({ app, baseUrl } = await startServer());
    fixtures = new AccountsFixtures(container.getConnectionUri());
    anonymous = serverClient(baseUrl);
    owner = serverClient(
      baseUrl,
      (await fixtures.signUpOwner(anonymous)).sessionToken,
    );
  });

  afterAll(async () => {
    await app?.close();
    await container?.stop();
  });

  const SOMEONE = "01900000-0000-7000-8000-000000000000";

  const callsWithoutSession: Record<string, () => Promise<unknown>> = {
    "account.me": () => anonymous.account.me(),
    "account.rename": () => anonymous.account.rename({ name: "Someone" }),
    "links.createInvitation": () => anonymous.links.createInvitation({}),
    "links.createReset": () =>
      anonymous.links.createReset({ memberId: SOMEONE }),
    "links.revoke": () => anonymous.links.revoke({ linkId: SOMEONE }),
    "devices.list": () => anonymous.devices.list(),
    "devices.signOut": () => anonymous.devices.signOut({ deviceId: SOMEONE }),
    "members.list": () => anonymous.members.list(),
    "members.directory": () => anonymous.members.directory(),
    "members.remove": () => anonymous.members.remove({ memberId: SOMEONE }),
    "members.resetPassword": () =>
      anonymous.members.resetPassword({ memberId: SOMEONE }),
    "sync.push": () =>
      anonymous.sync.push({
        clientId: SOMEONE,
        mutations: [{ id: 1, name: "task.save", args: {} }],
      }),
    "sync.pull": () => anonymous.sync.pull({ after: 0, limit: 1 }),
    "documents.upload": () =>
      anonymous.documents.upload({
        query: { hash: "a".repeat(64) },
        body: new File(["# Plan\n"], "plan.md"),
      }),
    "documents.list": () => anonymous.documents.list({ taskId: SOMEONE }),
    "documents.read": () => anonymous.documents.read({ id: SOMEONE }),
    "conversations.appendChunk": () =>
      anonymous.conversations.appendChunk({
        query: {
          copy: SOMEONE,
          conversation: "conversation",
          session: SOMEONE,
          task: SOMEONE,
          seq: 0,
          start: 0,
          hash: "a".repeat(64),
        },
        body: new File(["{}"], "chunk.gz"),
      }),
    "conversations.appendSideChunk": () =>
      anonymous.conversations.appendSideChunk({
        query: {
          copy: SOMEONE,
          file: SOMEONE,
          path: "subagents/agent.jsonl",
          seq: 0,
          start: 0,
          hash: "a".repeat(64),
        },
        body: new File(["{}"], "chunk.gz"),
      }),
    "conversations.deleteCopies": () =>
      anonymous.conversations.deleteCopies({ taskId: SOMEONE }),
    "conversations.markMoved": () =>
      anonymous.conversations.markMoved({ copyIds: [SOMEONE], isMoved: true }),
    "conversations.listCopies": () =>
      anonymous.conversations.listCopies({
        sessions: [SOMEONE],
        limit: 1,
      }),
    "conversations.listSideFiles": () =>
      anonymous.conversations.listSideFiles({ copy: SOMEONE }),
    "conversations.readChunk": () =>
      anonymous.conversations.readChunk({ copy: SOMEONE, seq: 0 }),
    "load.putHours": () => anonymous.load.putHours({ rows: [] }),
    "load.share": () => anonymous.load.share({ shares: true }),
    "costs.append": () => anonymous.costs.append({ slots: [], sessions: [] }),
    "costs.forget": () => anonymous.costs.forget({ taskIds: [SOMEONE] }),
    "costs.pull": () =>
      anonymous.costs.pull({ after: 0, limit: 1, who: "everyone" }),
    "skillUses.append": () => anonymous.skillUses.append({ uses: [] }),
    "flowStepStarts.append": () =>
      anonymous.flowStepStarts.append({ starts: [] }),
    "frictions.report": () =>
      anonymous.frictions.report({
        frictions: [
          {
            id: SOMEONE,
            reportedAt: "2026-12-05T09:30:00.000Z",
            sentence: "The README skips a step.",
            taskId: SOMEONE,
            sessionId: SOMEONE,
            repo: { name: "billing", remote: null },
            model: "claude-opus-4-1",
            claudeCodeVersion: null,
          },
        ],
      }),
    "insights.filters": () => anonymous.insights.filters(),
    "insights.frictions": () => anonymous.insights.frictions({ period: "30d" }),
    "insights.conversations": () =>
      anonymous.insights.conversations({ period: "30d" }),
    "insights.comments": () => anonymous.insights.comments({ period: "30d" }),
    "insights.skills": () => anonymous.insights.skills({ period: "30d" }),
    "insights.load": () => anonymous.insights.load({ period: "30d" }),
    "insights.overview": () => anonymous.insights.overview({ period: "30d" }),
    "storage.status": () => anonymous.storage.status(),
    "storage.policies": () => anonymous.storage.policies(),
    "storage.read": () => anonymous.storage.read({ period: "30d" }),
    "storage.previewPolicy": () =>
      anonymous.storage.previewPolicy({
        kind: "frictions",
        keep: false,
        maxAgeDays: null,
        maxBytes: null,
      }),
    "storage.setPolicy": () =>
      anonymous.storage.setPolicy({
        kind: "frictions",
        keep: false,
        maxAgeDays: null,
        maxBytes: null,
        confirmed: true,
        revision: 1,
      }),
    "storage.undoPolicy": () =>
      anonymous.storage.undoPolicy({ kind: "frictions" }),
    "storage.previewLimit": () =>
      anonymous.storage.previewLimit({ maxBytes: null }),
    "storage.setLimit": () =>
      anonymous.storage.setLimit({ maxBytes: null, revision: 0 }),
    "storage.breakdown": () => anonymous.storage.breakdown(),
    "sending.rules": () => anonymous.sending.rules(),
    "sending.setRule": () =>
      anonymous.sending.setRule({
        kind: "documents",
        rule: "choice",
        revision: 0,
      }),
    "sending.report": () => anonymous.sending.report({ sends: [] }),
    "sending.coverage": () => anonymous.sending.coverage(),
    "serverUpdate.read": () => anonymous.serverUpdate.read(),
    "serverUpdate.start": () =>
      anonymous.serverUpdate.start({ version: "9.0.0" }),
  };

  it("calls, below, every procedure of the contract that is not public", () => {
    const guarded = Object.entries(serverContract).flatMap(
      ([group, procedures]) =>
        Object.entries(procedures as Record<string, unknown>).flatMap(
          ([name, procedure]) =>
            isContractProcedure(procedure) &&
            (procedure["~orpc"].meta as Partial<AccessMeta>).access !== "public"
              ? [`${group}.${name}`]
              : [],
        ),
    );

    expect(Object.keys(callsWithoutSession).toSorted()).toEqual(
      guarded.toSorted(),
    );
  });

  it.each(Object.keys(callsWithoutSession))(
    "asks a caller with no session to sign in on %s",
    async (name) => {
      await expect(callsWithoutSession[name]?.()).rejects.toMatchObject({
        code: "AUTH.UNAUTHORIZED",
        status: 401,
      });
    },
  );

  it("asks a caller with a session it does not know to sign in", async () => {
    await expect(
      serverClient(baseUrl, "not-a-session").account.me(),
    ).rejects.toMatchObject({ code: "AUTH.UNAUTHORIZED", status: 401 });
  });

  it("fails loudly, never as signed out, on a session it cannot read", async () => {
    const { client, memberId } = await join("hugo.bernard@example.com");
    await fixtures.query("update auth_user set role = null where id = $1", [
      memberId,
    ]);

    await expect(client.account.me()).rejects.toMatchObject({
      code: "INTERNAL_SERVER_ERROR",
      status: 500,
    });
  });

  it("forbids a member to invite", async () => {
    const { client } = await join("thomas.petit@example.com");

    await expect(client.links.createInvitation({})).rejects.toMatchObject({
      code: "AUTH.FORBIDDEN",
      status: 403,
    });
  });

  it("lets an admin invite", async () => {
    const { client, memberId } = await join("lea.moreau@example.com");
    await fixtures.query("update auth_user set role = 'admin' where id = $1", [
      memberId,
    ]);

    await expect(client.links.createInvitation({})).resolves.toMatchObject({
      url: expect.stringContaining("/invite/"),
    });
  });

  it.each([
    ["POST", "/api/auth/sign-up/email"],
    ["POST", "/api/auth/admin/impersonate-user"],
    ["POST", "/api/auth/admin/create-user"],
    ["POST", "/api/auth/sign-out"],
    ["POST", "/api/auth/request-password-reset"],
    ["GET", "/api/auth/get-session"],
    ["GET", "/api/auth/ok"],
    ["GET", "/api/auth/sign-in/email"],
    ["POST", "/api/auth"],
  ])("answers %s %s with 404", async (method, path) => {
    const response = await fetch(`${baseUrl}${path}`, {
      method,
      headers: { "content-type": "application/json" },
      ...(method === "POST"
        ? {
            body: JSON.stringify({
              email: "intruder@example.com",
              password: PASSWORD,
              name: "Intruder",
            }),
          }
        : {}),
    });

    expect(response.status).toBe(404);
    await expect(
      fixtures.query("select id from auth_user where email = $1", [
        "intruder@example.com",
      ]),
    ).resolves.toEqual([]);
  });

  it("keeps the sign-in route's shape: email and password in, a token out", async () => {
    const response = await signIn({
      baseUrl,
      email: OWNER_EMAIL,
      password: PASSWORD,
    });

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toMatchObject({
      token: expect.stringMatching(/^\S+$/),
      user: { email: OWNER_EMAIL },
    });
  });

  it("refuses a wrong password with 401 INVALID_EMAIL_OR_PASSWORD", async () => {
    const response = await signIn({
      baseUrl,
      email: OWNER_EMAIL,
      password: "not the right password",
    });

    expect(response.status).toBe(401);
    await expect(response.json()).resolves.toMatchObject({
      code: SIGN_IN_REFUSED_CODE,
    });
  });

  it("refuses a malformed email with 400 INVALID_EMAIL", async () => {
    const response = await signIn({
      baseUrl,
      email: "not-an-email",
      password: PASSWORD,
    });

    expect(response.status).toBe(400);
    await expect(response.json()).resolves.toMatchObject({
      code: SIGN_IN_INVALID_EMAIL_CODE,
    });
  });

  describe("on a fresh server", () => {
    let fresh: NestExpressApplication;
    let freshUrl: string;

    beforeAll(async () => {
      ({ app: fresh, baseUrl: freshUrl } = await startServer());
    });

    afterAll(async () => {
      await fresh?.close();
    });

    function inspect(): Promise<Response> {
      return fetch(`${freshUrl}/api/v1/links/inspect`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ token: "A".repeat(43) }),
      });
    }

    it("limits link inspection to 20 calls a minute from one address", async () => {
      for (let call = 1; call <= 20; call += 1) {
        expect((await inspect()).status).toBe(404);
      }

      const limited = await inspect();

      expect(limited.status).toBe(429);
      expect(Number(limited.headers.get("retry-after"))).toBeGreaterThan(0);
      await expect(limited.json()).resolves.toMatchObject({
        defined: true,
        code: "SERVER.RATE_LIMITED",
        data: { retryAfterSeconds: expect.any(Number) },
      });
    });
  });
});
