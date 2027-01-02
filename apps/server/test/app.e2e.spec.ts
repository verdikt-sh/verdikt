import type { NestExpressApplication } from "@nestjs/platform-express";
import { reportMessageHandlers } from "@repo/core/test-utils/message-handlers";
import { startPostgres } from "@repo/core/test-utils/postgres.container";
import { CURRENT_PROTOCOL } from "@repo/server-contract/protocol";
import type { StartedPostgreSqlContainer } from "@testcontainers/postgresql";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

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

describe("server", () => {
  let container: StartedPostgreSqlContainer;
  let app: NestExpressApplication;
  let baseUrl: string;
  let client: ServerClient;

  beforeAll(async () => {
    container = await startPostgres();
    useServerEnvironment(container.getConnectionUri(), {
      VERDIKT_APP_VERSION: "0.3.1",
    });
    ({ app, baseUrl } = await startServer());
    client = serverClient(baseUrl);
  });

  afterAll(async () => {
    await app?.close();
    await container?.stop();
  });

  it("registers a handler for every message its core modules declare", async () => {
    const report = await reportMessageHandlers(app);

    expect(report.checked).toContain("GetHealthQuery");
    expect(report.missing).toEqual([]);
    expect(report.misplaced).toEqual([]);
  });

  it("says it is alive and migrated on /health", async () => {
    const response = await fetch(`${baseUrl}/health`);

    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("no-store");
    await expect(response.json()).resolves.toEqual({
      status: "up",
      migrations: "up",
      firstAdmin: "awaited",
    });
    expect(response.headers.get("x-request-id")).toMatch(/^[0-9a-f-]{36}$/);
  });

  it("says it is ready once started, with the database up, on /ready", async () => {
    const response = await fetch(`${baseUrl}/ready`);

    expect(response.status).toBe(200);
    expect(response.headers.get("retry-after")).toBeNull();
    await expect(response.json()).resolves.toEqual({
      status: "up",
      checks: { database: "up" },
    });
  });

  it("tells any app its version, protocol, app floor and features", async () => {
    await expect(client.compatibility.get()).resolves.toEqual({
      server: { version: "0.3.1", protocol: CURRENT_PROTOCOL },
      app: { minProtocol: 1, minVersion: "0.1.0" },
      features: [
        "sync",
        "member-names",
        "load",
        "skill-uses",
        "frictions",
        "insights",
        "flow-step-starts",
        "task-activity",
        "conversation-deletion",
        "conversation-reading",
        "automations",
        "labels",
        "costs",
        "insights-mine",
        "server-update",
        "send-rules",
        "storage-policies",
        "conversation-side-files",
        "conversations",
      ],
    });
  });

  it("gives a request id to a call of the contract too", async () => {
    const response = await fetch(`${baseUrl}/api/v1/compatibility`, {
      headers: { "x-request-id": "trace-02" },
    });

    expect(response.status).toBe(200);
    expect(response.headers.get("x-request-id")).toBe("trace-02");
  });

  it("echoes a well-formed request id", async () => {
    const response = await fetch(`${baseUrl}/health`, {
      headers: { "x-request-id": "trace-01.ab_C" },
    });

    expect(response.headers.get("x-request-id")).toBe("trace-01.ab_C");
  });

  it.each([
    ["too long", "a".repeat(129)],
    ["holding a space", "two words"],
    ["holding a quote", 'say"hi'],
  ])("replaces a request id %s with a fresh one", async (_case, sent) => {
    const response = await fetch(`${baseUrl}/health`, {
      headers: { "x-request-id": sent },
    });

    expect(response.headers.get("x-request-id")).toMatch(/^[0-9a-f-]{36}$/);
  });

  it("answers an unknown route through the exception filter", async () => {
    const response = await fetch(`${baseUrl}/nowhere`);

    expect(response.status).toBe(404);
    await expect(response.json()).resolves.toMatchObject({
      statusCode: 404,
      code: null,
    });
  });

  it("answers an unknown procedure path with 404", async () => {
    const response = await fetch(`${baseUrl}/api/v1/nowhere`);

    expect(response.status).toBe(404);
  });

  describe("as a test server told to announce another compatibility", () => {
    let testServer: NestExpressApplication;
    let testClient: ServerClient;

    beforeAll(async () => {
      useServerEnvironment(container.getConnectionUri(), {
        VERDIKT_APP_VERSION: "0.2.3",
        VERDIKT_COMPAT_PROTOCOL: "3",
        VERDIKT_COMPAT_MIN_APP_PROTOCOL: "2",
        VERDIKT_COMPAT_MIN_APP_VERSION: "0.4.0",
      });
      const started = await startServer();
      testServer = started.app;
      testClient = serverClient(started.baseUrl);
    });

    afterAll(async () => {
      await testServer?.close();
    });

    it("announces what its environment says", async () => {
      await expect(testClient.compatibility.get()).resolves.toEqual({
        server: { version: "0.2.3", protocol: 3 },
        app: { minProtocol: 2, minVersion: "0.4.0" },
        features: [
          "sync",
          "member-names",
          "load",
          "skill-uses",
          "frictions",
          "insights",
          "flow-step-starts",
          "task-activity",
          "conversation-deletion",
          "conversation-reading",
          "automations",
          "labels",
          "costs",
          "insights-mine",
          "server-update",
          "send-rules",
          "storage-policies",
          "conversation-side-files",
          "conversations",
        ],
      });
    });
  });
});
