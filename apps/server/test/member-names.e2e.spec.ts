import type { NestExpressApplication } from "@nestjs/platform-express";
import { startPostgres } from "@repo/core/test-utils/postgres.container";
import { MEMBER_NAME_LENGTH } from "@repo/server-contract/account.contract";
import type { StartedPostgreSqlContainer } from "@testcontainers/postgresql";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import {
  AccountsFixtures,
  type Joined,
  PASSWORD,
  join,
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

describe("the name a member goes by in their organization", () => {
  let container: StartedPostgreSqlContainer;
  let app: NestExpressApplication;
  let baseUrl: string;
  let owner: ServerClient;
  let thomas: Joined;

  beforeAll(async () => {
    container = await startPostgres();
    useServerEnvironment(container.getConnectionUri());
    ({ app, baseUrl } = await startServer());
    const fixtures = new AccountsFixtures(container.getConnectionUri());
    const signedUp = await fixtures.signUpOwner(serverClient(baseUrl));
    owner = serverClient(baseUrl, signedUp.sessionToken);
    thomas = await join({ baseUrl, owner, email: "thomas.petit@example.com" });
  });

  afterAll(async () => {
    await app?.close();
    await container?.stop();
  });

  async function nameInDirectory(
    memberId: string,
  ): Promise<string | undefined> {
    const { members } = await owner.members.directory();
    return members.find(({ id }) => id === memberId)?.name;
  }

  it("takes the name a newcomer typed when they accept their invitation", async () => {
    const link = await owner.links.createInvitation({
      email: "ines.laurent@example.com",
    });

    const accepted = await serverClient(baseUrl).links.accept({
      token: tokenOf(link.url),
      password: PASSWORD,
      deviceName: "Mac",
      appVersion: "0.1.0",
      name: "  Inès L.  ",
    });

    expect(accepted.member.name).toBe("Inès L.");
    await expect(nameInDirectory(accepted.member.id)).resolves.toBe("Inès L.");
  });

  it("names a newcomer after their email when they typed no name", async () => {
    await expect(nameInDirectory(thomas.memberId)).resolves.toBe(
      "Thomas Petit",
    );
  });

  it("lets a member rename themself, and shows the new name in the directory", async () => {
    const renamed = await thomas.client.account.rename({ name: " Tom " });

    expect(renamed).toMatchObject({
      id: thomas.memberId,
      name: "Tom",
      email: "thomas.petit@example.com",
    });
    await expect(nameInDirectory(thomas.memberId)).resolves.toBe("Tom");
  });

  it("moves the directory number of every pull of the organization on a rename", async () => {
    const before = await owner.sync.pull({ after: 0 });

    await thomas.client.account.rename({ name: "Thomas P." });

    await expect
      .poll(
        async () =>
          (await owner.sync.pull({ after: before.reached })).directory,
      )
      .toBeGreaterThan(before.directory ?? 0);
    const after = await owner.sync.pull({ after: before.reached });
    expect(after.changes).toEqual([]);
  });

  it("leaves the directory number alone when the name does not change", async () => {
    const renamed = await owner.sync.pull({ after: 0 });
    await thomas.client.account.rename({ name: "Thomas Petit" });
    await expect
      .poll(async () => (await owner.sync.pull({ after: 0 })).directory)
      .toBeGreaterThan(renamed.directory ?? 0);
    const before = await owner.sync.pull({ after: 0 });

    await thomas.client.account.rename({ name: "Thomas Petit" });

    await expect(
      owner.sync.pull({ after: before.reached }),
    ).resolves.toMatchObject({
      directory: before.directory,
      reached: before.reached,
    });
  });

  it("refuses an empty name and one too long", async () => {
    await expect(
      thomas.client.account.rename({ name: "   " }),
    ).rejects.toMatchObject({ status: 400 });
    await expect(
      thomas.client.account.rename({
        name: "x".repeat(MEMBER_NAME_LENGTH.max + 1),
      }),
    ).rejects.toMatchObject({ status: 400 });
  });

  it("refuses a rename without a session", async () => {
    await expect(
      serverClient(baseUrl).account.rename({ name: "Someone" }),
    ).rejects.toMatchObject({ code: "AUTH.UNAUTHORIZED", status: 401 });
  });
});
