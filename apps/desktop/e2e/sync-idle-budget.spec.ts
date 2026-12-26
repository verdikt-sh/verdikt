import { randomUUID } from "node:crypto";
import { existsSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";

import { expect, test } from "@playwright/test";

import { TIMING_TAG, withApp } from "./launch-app.js";
import {
  connectTo,
  type RealServer,
  useRealPostgres,
  withRealServer,
} from "./real-server.js";
import {
  openApp,
  openOrganization,
  organizationCard,
} from "./server-screen.js";
import { leaveSettings, OWNER, syncStatus } from "./sync-screen.js";

const IDLE_MS = 30_000;
const IDLES_A_WHILE = 120_000;
const PULL_PATH = "/api/v1/sync/pull";
const QUIET_MS = 2000;
const MEMBER = { email: "sam@northwind.dev", password: "member-password-1" };
const PLAN = ["# The plan", "", "We shard the store by key.", ""].join("\n");
const COPIES = "shared-documents";
const ADDED_FILES = "repo";

useRealPostgres();

async function settledAfterTheFirstPull(server: RealServer): Promise<void> {
  await expect
    .poll(() => server.requestsSince(0, PULL_PATH))
    .toBeGreaterThan(0);
  let heard = -1;
  while (heard !== server.requestsSince(0)) {
    heard = server.requestsSince(0);
    await sleep(QUIET_MS);
  }
}

async function samSharesAPlan(
  server: RealServer,
  token: string,
): Promise<string> {
  const now = new Date().toISOString();
  const row = {
    visibility: "organization",
    createdAt: now,
    updatedAt: now,
    deletedAt: null,
  };
  const taskId = randomUUID();
  const contentHash = await server.uploadAs(token, PLAN);
  await server.pushAs(token, randomUUID(), [
    {
      id: 1,
      name: "task.save",
      args: {
        ...row,
        id: taskId,
        title: "Shard the token store",
        repoName: "verdikt",
        branch: null,
        position: 1,
        state: "on",
        pinned: false,
        archivedAt: null,
        archivedDocuments: null,
      },
    },
    {
      id: 2,
      name: "document.save",
      args: {
        ...row,
        id: randomUUID(),
        taskId,
        path: "plan.md",
        contentHash,
        size: Buffer.byteLength(PLAN),
      },
    },
  ]);
  return taskId;
}

function copied(userData: string, taskId: string): boolean {
  const root = join(userData, COPIES);
  if (!existsSync(root)) return false;
  return readdirSync(root).some((org) =>
    existsSync(join(root, org, taskId, ADDED_FILES, "plan.md")),
  );
}

test(
  "a synced app left alone for 30 seconds sends the server no request",
  { tag: TIMING_TAG },
  async () => {
    test.setTimeout(IDLES_A_WHILE);
    await withRealServer(async (server) => {
      await server.createOwner(OWNER);
      const userData = test.info().outputPath("user-data");

      await withApp(userData, async (app) => {
        const page = await openApp(app, "light");
        await openOrganization(app, page);
        await connectTo(page, server, OWNER);
        await expect(organizationCard(page)).toBeVisible();
        await leaveSettings(page);
        await expect(syncStatus(page)).toHaveText("Synced");
        await settledAfterTheFirstPull(server);
        const mark = server.mark();

        await sleep(IDLE_MS);

        expect(server.requestsSince(mark)).toBe(0);
      });
    });
  },
);

test(
  "a synced app that copied a colleague's document in the background then sends the server no request for 30 seconds",
  { tag: TIMING_TAG },
  async () => {
    test.setTimeout(IDLES_A_WHILE);
    await withRealServer(async (server) => {
      const ownerToken = await server.createOwner(OWNER);
      const samToken = await server.accept(
        await server.createInvitation(ownerToken),
        MEMBER,
      );
      const taskId = await samSharesAPlan(server, samToken);
      const userData = test.info().outputPath("user-data");

      await withApp(userData, async (app) => {
        const page = await openApp(app, "light");
        await openOrganization(app, page);
        await connectTo(page, server, OWNER);
        await leaveSettings(page);
        await expect(syncStatus(page)).toHaveText("Synced");
        await expect.poll(() => copied(userData, taskId)).toBe(true);
        await settledAfterTheFirstPull(server);
        const mark = server.mark();

        await sleep(IDLE_MS);

        expect(server.requestsSince(mark)).toBe(0);
      });
    });
  },
);
