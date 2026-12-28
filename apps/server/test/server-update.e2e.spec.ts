import type { NestExpressApplication } from "@nestjs/platform-express";
import { startPostgres } from "@repo/core/test-utils/postgres.container";
import type { StartedPostgreSqlContainer } from "@testcontainers/postgresql";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { AccountsFixtures, PASSWORD, tokenOf } from "./accounts-fixtures";
import { startServer } from "./in-process-server";
import {
  type ServerClient,
  serverClient,
  useServerEnvironment,
} from "./server-under-test";

const LATER = "99.0.0";

describe("updating the server from the app", () => {
  let container: StartedPostgreSqlContainer;
  let app: NestExpressApplication;
  let baseUrl: string;
  let owner: ServerClient;
  let fixtures: AccountsFixtures;

  async function join(
    email: string,
    role: "admin" | "member",
  ): Promise<ServerClient> {
    const link = await owner.links.createInvitation({ email });
    const { sessionToken } = await serverClient(baseUrl).links.accept({
      token: tokenOf(link.url),
      password: PASSWORD,
      deviceName: "Mac",
      appVersion: "0.7.0",
    });
    await fixtures.query("update auth_user set role = $1 where email = $2", [
      role,
      email,
    ]);
    return serverClient(baseUrl, sessionToken);
  }

  beforeAll(async () => {
    container = await startPostgres();
    useServerEnvironment(container.getConnectionUri());
    ({ app, baseUrl } = await startServer());
    fixtures = new AccountsFixtures(container.getConnectionUri());
    owner = serverClient(
      baseUrl,
      (await fixtures.signUpOwner(serverClient(baseUrl))).sessionToken,
    );
  });

  afterAll(async () => {
    await app?.close();
    await container?.stop();
  });

  it("tells an admin the versions of the members' apps, and refuses to update a server its host did not let", async () => {
    const admin = await join("ada@example.com", "admin");

    await expect(admin.serverUpdate.read()).resolves.toMatchObject({
      way: "none",
      run: null,
      appVersions: expect.arrayContaining([
        { version: "0.1.0", devices: 1 },
        { version: "0.7.0", devices: 1 },
      ]),
    });
    await expect(
      admin.serverUpdate.start({ version: LATER }),
    ).rejects.toMatchObject({
      code: "SERVER_UPDATE.NOT_OFFERED",
      status: 409,
    });
  });

  it("refuses an address in place of a version", async () => {
    await expect(
      owner.serverUpdate.start({ version: "https://evil.example/image" }),
    ).rejects.toMatchObject({ code: "SERVER_UPDATE.VERSION_REFUSED" });
  });

  it("refuses a member, who reads nothing and starts nothing", async () => {
    const member = await join("mia@example.com", "member");

    await expect(member.serverUpdate.read()).rejects.toMatchObject({
      status: 403,
    });
    await expect(
      member.serverUpdate.start({ version: LATER }),
    ).rejects.toMatchObject({ status: 403 });
  });
});
