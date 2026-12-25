import type { NestExpressApplication } from "@nestjs/platform-express";
import { startPostgres } from "@repo/core/test-utils/postgres.container";
import type { StartedPostgreSqlContainer } from "@testcontainers/postgresql";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { AccountsFixtures, join, tokenOf } from "./accounts-fixtures";
import { startServer } from "./in-process-server";
import {
  type ServerClient,
  clientFromManyAddresses,
  serverClient,
  useServerEnvironment,
} from "./server-under-test";

const NEW_PASSWORD = "a brand new passphrase";

describe("several reset links for one member", () => {
  let container: StartedPostgreSqlContainer;
  let app: NestExpressApplication;
  let baseUrl: string;
  let fixtures: AccountsFixtures;
  let anonymous: ServerClient;
  let owner: ServerClient;

  beforeAll(async () => {
    container = await startPostgres();
    useServerEnvironment(container.getConnectionUri(), {
      TRUSTED_PROXIES: "loopback",
    });
    ({ app, baseUrl } = await startServer());
    fixtures = new AccountsFixtures(container.getConnectionUri());
    anonymous = clientFromManyAddresses(baseUrl);
    owner = serverClient(
      baseUrl,
      (await fixtures.signUpOwner(anonymous)).sessionToken,
    );
  });

  afterAll(async () => {
    await app?.close();
    await container?.stop();
  });

  function stateOf(url: string): Promise<string> {
    return anonymous.links
      .inspect({ token: tokenOf(url) })
      .then(({ state }) => state);
  }

  function acceptReset(url: string) {
    return anonymous.links.accept({
      token: tokenOf(url),
      password: NEW_PASSWORD,
      deviceName: "Mac",
      appVersion: "0.1.0",
    });
  }

  it("keeps only the newest one, and answers for the older as for an expired link", async () => {
    const emma = await join({
      baseUrl,
      owner,
      email: "emma.garnier@example.com",
    });
    const older = await owner.links.createReset({ memberId: emma.memberId });
    const newer = await owner.links.createReset({ memberId: emma.memberId });
    const lapsed = await owner.links.createReset({ memberId: emma.memberId });
    await fixtures.query(
      "update link set expires_at = created_at where id = $1",
      [lapsed.id],
    );
    const newest = await owner.links.createReset({
      memberId: emma.memberId,
    });

    const expired = await anonymous.links.inspect({
      token: tokenOf(lapsed.url),
    });
    expect(expired).toMatchObject({
      state: "expired",
      invitedBy: null,
      email: null,
    });
    for (const { url } of [older, newer]) {
      await expect(
        anonymous.links.inspect({ token: tokenOf(url) }),
      ).resolves.toEqual(expired);
      await expect(acceptReset(url)).rejects.toMatchObject({
        code: "LINK.EXPIRED",
        status: 410,
      });
    }
    await expect(stateOf(newest.url)).resolves.toBe("valid");
    await expect(acceptReset(newest.url)).resolves.toMatchObject({
      member: { id: emma.memberId },
    });
  });

  it("leaves another member's reset link and the invitations alone", async () => {
    const jules = await join({
      baseUrl,
      owner,
      email: "jules.fabre@example.com",
    });
    const chloe = await join({
      baseUrl,
      owner,
      email: "chloe.andre@example.com",
    });
    const other = await owner.links.createReset({ memberId: chloe.memberId });
    const open = await owner.links.createInvitation({});
    const named = await owner.links.createInvitation({
      email: "someone.new@example.com",
    });

    await owner.links.createReset({ memberId: jules.memberId });
    const used = await owner.links.createReset({ memberId: jules.memberId });
    await acceptReset(used.url);

    for (const { url } of [other, open, named]) {
      await expect(stateOf(url)).resolves.toBe("valid");
    }
  });

  it("keeps a used link used when a new one is created", async () => {
    const louis = await join({
      baseUrl,
      owner,
      email: "louis.mercier@example.com",
    });
    const used = await owner.links.createReset({ memberId: louis.memberId });
    await acceptReset(used.url);

    await owner.links.createReset({ memberId: louis.memberId });

    await expect(stateOf(used.url)).resolves.toBe("used");
  });

  it("leaves one valid link when two are created at the same moment", async () => {
    const sarah = await join({
      baseUrl,
      owner,
      email: "sarah.colin@example.com",
    });
    const locked = await fixtures.lockMember(sarah.memberId);
    let creations: ReturnType<typeof owner.links.createReset>[] = [];
    try {
      creations = [1, 2].map(() =>
        owner.links.createReset({ memberId: sarah.memberId }),
      );
      await locked.waitForBlocked(2);
    } finally {
      await locked.release();
    }

    const links = await Promise.all(creations);
    const states = await Promise.all(links.map(({ url }) => stateOf(url)));
    expect(states.toSorted()).toEqual(["expired", "valid"]);
  });

  it("refuses a link accepted while a newer one is being created", async () => {
    const adam = await join({
      baseUrl,
      owner,
      email: "adam.leroy@example.com",
    });
    const older = await owner.links.createReset({ memberId: adam.memberId });
    const locked = await fixtures.lockMember(adam.memberId);
    const racing: Promise<unknown>[] = [];
    let creation: ReturnType<typeof owner.links.createReset> | null = null;
    try {
      creation = owner.links.createReset({ memberId: adam.memberId });
      racing.push(creation);
      await locked.waitForBlocked(1);
      racing.push(acceptReset(older.url));
      await locked.waitForBlocked(2);
    } finally {
      await locked.release();
    }

    await expect(Promise.allSettled(racing)).resolves.toMatchObject([
      { status: "fulfilled" },
      { status: "rejected", reason: { code: "LINK.EXPIRED", status: 410 } },
    ]);
    const newer = await creation;
    await expect(stateOf(newer.url)).resolves.toBe("valid");
    await expect(adam.client.account.me()).resolves.toBeDefined();
  });

  it("accepts one of two links left valid by an earlier release, and ends the other", async () => {
    const manon = await join({
      baseUrl,
      owner,
      email: "manon.dupuis@example.com",
    });
    const links = [
      await owner.links.createReset({ memberId: manon.memberId }),
      await owner.links.createReset({ memberId: manon.memberId }),
    ];
    await fixtures.query(
      "update link set revoked_at = null where member_id = $1",
      [manon.memberId],
    );
    const locked = await fixtures.lockMember(manon.memberId);
    let racing: Promise<unknown>[] = [];
    try {
      racing = links.map(({ url }) => acceptReset(url));
      await locked.waitForBlocked(2);
    } finally {
      await locked.release();
    }

    const outcomes = await Promise.allSettled(racing);
    expect(outcomes.map(({ status }) => status).toSorted()).toEqual([
      "fulfilled",
      "rejected",
    ]);
    expect(outcomes.find(({ status }) => status === "rejected")).toMatchObject({
      reason: { code: "LINK.EXPIRED", status: 410 },
    });
    const states = await Promise.all(links.map(({ url }) => stateOf(url)));
    expect(states.toSorted()).toEqual(["expired", "used"]);
  });
});
