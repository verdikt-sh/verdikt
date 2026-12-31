import { randomUUIDv7 } from "node:crypto";

import type { NestExpressApplication } from "@nestjs/platform-express";
import { startPostgres } from "@repo/core/test-utils/postgres.container";
import {
  APP_VERSION_HEADER,
  DEVICE_NAME_HEADER,
  signInResponseSchema,
} from "@repo/server-contract/sign-in";
import type { StartedPostgreSqlContainer } from "@testcontainers/postgresql";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import type {
  AccountRepositoryPort,
  Admission,
} from "~/accounts/database/account.repository.port";
import { LinkTokenVO } from "~/accounts/domain/link/link-token.vo";
import { SessionGrant } from "~/auth/session-grant";

import {
  AccountsFixtures,
  OWNER_EMAIL,
  PASSWORD,
  signIn,
  tokenOf,
} from "./accounts-fixtures";
import {
  ORGANIZATION_NAME,
  type ServerClient,
  serverClient,
  useServerEnvironment,
} from "./server-under-test";

const PUBLIC_URL = "http://localhost:3000";
const DAY_MS = 24 * 60 * 60 * 1000;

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

describe("an invitation, from the link an owner copies to the member who signs in", () => {
  let container: StartedPostgreSqlContainer;
  let app: NestExpressApplication;
  let baseUrl: string;
  let fixtures: AccountsFixtures;
  let anonymous: ServerClient;
  let owner: ServerClient;
  let ownerName: string;

  beforeAll(async () => {
    container = await startPostgres();
    useServerEnvironment(container.getConnectionUri());
    ({ app, baseUrl } = await startServer());
    fixtures = new AccountsFixtures(container.getConnectionUri());
    anonymous = serverClient(baseUrl);
    const { sessionToken } = await fixtures.signUpOwner(anonymous);
    owner = serverClient(baseUrl, sessionToken);
    ownerName = (await owner.account.me()).member.name;
  });

  afterAll(async () => {
    await app?.close();
    await container?.stop();
  });

  it("makes the first admin the owner, named after their email", async () => {
    await expect(owner.account.me()).resolves.toMatchObject({
      member: { name: "Marie Dubois", email: OWNER_EMAIL, role: "owner" },
      organization: { name: ORGANIZATION_NAME },
      server: { url: PUBLIC_URL },
    });
  });

  it("issues an invitation link that lasts seven days", async () => {
    const before = Date.now();

    const link = await owner.links.createInvitation({});

    expect(link.url).toMatch(
      new RegExp(`^${PUBLIC_URL}/invite/[A-Za-z0-9_-]{43}$`),
    );
    const lifetime = Date.parse(link.expiresAt) - before;
    expect(lifetime).toBeGreaterThan(7 * DAY_MS - 60_000);
    expect(lifetime).toBeLessThanOrEqual(7 * DAY_MS + 60_000);
    const [row] = await fixtures.query<{ token_hash: string; role: string }>(
      "select token_hash, role from link where id = $1",
      [link.id],
    );
    expect(row?.role).toBe("member");
    expect(row?.token_hash).not.toContain(tokenOf(link.url));
  });

  it("shows who invited, to which organization, while the link is valid", async () => {
    const link = await owner.links.createInvitation({});

    await expect(
      anonymous.links.inspect({ token: tokenOf(link.url) }),
    ).resolves.toEqual({
      kind: "invite",
      state: "valid",
      organization: { name: ORGANIZATION_NAME },
      server: { url: PUBLIC_URL },
      invitedBy: ownerName,
      email: null,
      sendRules: [
        { kind: "documents", rule: "required" },
        { kind: "costs", rule: "required" },
        { kind: "conversations", rule: "required" },
        { kind: "side", rule: "choice" },
        { kind: "usage", rule: "required" },
        { kind: "frictions", rule: "required" },
        { kind: "load", rule: "choice" },
      ],
    });
  });

  it("refuses a token it never issued", async () => {
    await expect(
      anonymous.links.inspect({ token: "A".repeat(43) }),
    ).rejects.toMatchObject({ code: "LINK.NOT_FOUND", status: 404 });
  });

  it("lets the invited person join with the email they type, named after it", async () => {
    const link = await owner.links.createInvitation({});

    const accepted = await anonymous.links.accept({
      token: tokenOf(link.url),
      email: "Thomas.Petit@Example.com",
      password: PASSWORD,
      deviceName: "Thomas's Mac",
      appVersion: "0.1.0",
    });

    expect(accepted.member).toMatchObject({
      name: "Thomas Petit",
      email: "thomas.petit@example.com",
      role: "member",
    });
    await expect(
      serverClient(baseUrl, accepted.sessionToken).account.me(),
    ).resolves.toMatchObject({
      member: { id: accepted.member.id, role: "member" },
    });
  });

  it("joins with the email the invitation carries, and shows it while valid", async () => {
    const link = await owner.links.createInvitation({
      email: "lea.moreau@example.com",
    });
    const token = tokenOf(link.url);
    await expect(anonymous.links.inspect({ token })).resolves.toMatchObject({
      state: "valid",
      email: "lea.moreau@example.com",
    });

    const accepted = await anonymous.links.accept({
      token,
      password: PASSWORD,
      deviceName: "Léa's Mac",
      appVersion: "0.1.0",
    });

    expect(accepted.member).toMatchObject({
      name: "Lea Moreau",
      email: "lea.moreau@example.com",
    });
  });

  it("asks for an email when the invitation carries none, and keeps the link", async () => {
    const link = await owner.links.createInvitation({});
    const token = tokenOf(link.url);

    await expect(
      anonymous.links.accept({
        token,
        password: PASSWORD,
        deviceName: "Mac",
        appVersion: "0.1.0",
      }),
    ).rejects.toMatchObject({ code: "MEMBER.EMAIL_REQUIRED", status: 400 });
    await expect(anonymous.links.inspect({ token })).resolves.toMatchObject({
      state: "valid",
    });
  });

  it("refuses an email a member already uses, and keeps the link", async () => {
    const link = await owner.links.createInvitation({});
    const token = tokenOf(link.url);

    await expect(
      anonymous.links.accept({
        token,
        email: OWNER_EMAIL,
        password: PASSWORD,
        deviceName: "Mac",
        appVersion: "0.1.0",
      }),
    ).rejects.toMatchObject({ code: "MEMBER.EMAIL_TAKEN", status: 409 });
    await expect(anonymous.links.inspect({ token })).resolves.toMatchObject({
      state: "valid",
    });
  });

  it("says a used link is used, hides who sent it, and refuses it again", async () => {
    const link = await owner.links.createInvitation({
      email: "ines.laurent@example.com",
    });
    const token = tokenOf(link.url);
    const acceptance = {
      token,
      password: PASSWORD,
      deviceName: "Mac",
      appVersion: "0.1.0",
    };
    await anonymous.links.accept(acceptance);

    await expect(anonymous.links.inspect({ token })).resolves.toEqual({
      kind: "invite",
      state: "used",
      organization: { name: ORGANIZATION_NAME },
      server: { url: PUBLIC_URL },
      invitedBy: null,
      email: null,
    });
    await expect(anonymous.links.accept(acceptance)).rejects.toMatchObject({
      code: "LINK.USED",
      status: 409,
    });
  });

  it("says an expired link is expired and refuses it", async () => {
    const link = await owner.links.createInvitation({});
    const token = tokenOf(link.url);
    await fixtures.query(
      "update link set expires_at = now() - interval '1 minute' where id = $1",
      [link.id],
    );

    await expect(anonymous.links.inspect({ token })).resolves.toMatchObject({
      state: "expired",
      invitedBy: null,
    });
    await expect(
      anonymous.links.accept({
        token,
        email: "late@example.com",
        password: PASSWORD,
        deviceName: "Mac",
        appVersion: "0.1.0",
      }),
    ).rejects.toMatchObject({ code: "LINK.EXPIRED", status: 410 });
  });

  async function acceptDirectly(
    token: string,
    admission: Admission,
  ): Promise<unknown> {
    const at = new Date();
    const { ACCOUNT_REPOSITORY } =
      await import("~/accounts/database/account.repository.port");
    const accounts = app.get<AccountRepositoryPort>(ACCOUNT_REPOSITORY, {
      strict: false,
    });
    return accounts.acceptLink({
      tokenHash: new LinkTokenVO({ value: token }).hash(),
      at,
      admission,
      credential: { id: randomUUIDv7(), passwordHash: "salt:hash", at },
      session: new SessionGrant({
        id: randomUUIDv7(),
        token: "t".repeat(32),
        at,
        device: { deviceName: "Mac", appVersion: "0.1.0" },
      }),
    });
  }

  const lateComer: Admission = {
    kind: "join",
    newcomer: {
      id: randomUUIDv7(),
      name: "Late Comer",
      email: "late.comer@example.com",
    },
  };

  it.each([
    { change: "consumed_at = now()", refusal: "LINK.USED" },
    { change: "revoked_at = now()", refusal: "LINK.EXPIRED" },
    {
      change: "expires_at = now() - interval '1 minute'",
      refusal: "LINK.EXPIRED",
    },
  ])(
    "refuses a link the race guard misses ($change) with the error inspect would read",
    async ({ change, refusal }) => {
      const link = await owner.links.createInvitation({});
      const token = tokenOf(link.url);
      await fixtures.query(`update link set ${change} where id = $1`, [
        link.id,
      ]);

      await expect(acceptDirectly(token, lateComer)).rejects.toMatchObject({
        code: refusal,
      });
    },
  );

  it("refuses, and leaves unconsumed, a link whose kind disagrees with what accepting it would do", async () => {
    const invitation = tokenOf((await owner.links.createInvitation({})).url);

    await expect(
      acceptDirectly(invitation, { kind: "reset" }),
    ).rejects.toMatchObject({ code: "LINK.NOT_FOUND" });
    await expect(
      anonymous.links.inspect({ token: invitation }),
    ).resolves.toMatchObject({ state: "valid" });
  });

  describe("on a server whose link calls are not yet counted", () => {
    let freshApp: NestExpressApplication;
    let fresh: ServerClient;

    beforeAll(async () => {
      let freshUrl: string;
      ({ app: freshApp, baseUrl: freshUrl } = await startServer());
      fresh = serverClient(freshUrl);
    });

    afterAll(async () => {
      await freshApp?.close();
    });

    it.each([
      {
        name: "a revoked link",
        change: "revoked_at = now()",
        state: "expired",
        code: "LINK.EXPIRED",
      },
      {
        name: "a link consumed after it expired",
        change: "consumed_at = now(), expires_at = now() - interval '1 minute'",
        state: "used",
        code: "LINK.USED",
      },
      {
        name: "a link consumed then revoked",
        change: "consumed_at = now(), revoked_at = now()",
        state: "used",
        code: "LINK.USED",
      },
    ])(
      "reads $name as $state, and refuses it with $code",
      async ({ change, state, code }) => {
        const link = await owner.links.createInvitation({});
        const token = tokenOf(link.url);
        await fixtures.query(`update link set ${change} where id = $1`, [
          link.id,
        ]);

        await expect(fresh.links.inspect({ token })).resolves.toMatchObject({
          state,
        });
        await expect(
          fresh.links.accept({
            token,
            email: "someone@example.com",
            password: PASSWORD,
            deviceName: "Mac",
            appVersion: "0.1.0",
          }),
        ).rejects.toMatchObject({ code });
      },
    );

    it("lets no second owner in, and keeps the first one", async () => {
      const token = await fixtures.seedLink({
        kind: "first-admin",
        role: "owner",
        email: null,
        createdBy: null,
        expiresAt: null,
      });

      await expect(
        fresh.links.accept({
          token,
          email: "second.owner@example.com",
          password: PASSWORD,
          deviceName: "Mac",
          appVersion: "0.1.0",
        }),
      ).rejects.toMatchObject({ code: "LINK.USED", status: 409 });
      await expect(
        fixtures.query<{ email: string }>(
          "select email from auth_user where role = 'owner'",
        ),
      ).resolves.toEqual([{ email: OWNER_EMAIL }]);
    });
  });

  describe("then signs in again through Better Auth", () => {
    const email = "alex.martin@example.com";
    let acceptedSession: string;

    beforeAll(async () => {
      const link = await owner.links.createInvitation({ email });
      acceptedSession = (
        await anonymous.links.accept({
          token: tokenOf(link.url),
          password: PASSWORD,
          deviceName: "Alex's MacBook Air",
          appVersion: "0.1.0",
        })
      ).sessionToken;
    });

    it("gets a session token it reads its account with, on the device it names", async () => {
      const response = await signIn({
        baseUrl,
        email,
        password: PASSWORD,
        headers: {
          [DEVICE_NAME_HEADER]: encodeURIComponent("MacBook Pro 14″"),
          [APP_VERSION_HEADER]: "0.1.1",
        },
      });

      expect(response.status).toBe(200);
      const { token } = signInResponseSchema.parse(await response.json());
      const signedIn = await serverClient(baseUrl, token).account.me();
      expect(signedIn.member.email).toBe(email);
      const [session] = await fixtures.query<{
        id: string;
        device_name: string;
        app_version: string;
      }>(
        "select id, device_name, app_version from auth_session where token = $1",
        [token],
      );
      expect(session).toEqual({
        id: signedIn.deviceId,
        device_name: "MacBook Pro 14″",
        app_version: "0.1.1",
      });
    });

    it("keeps the device the invitation was accepted on", async () => {
      const account = await serverClient(baseUrl, acceptedSession).account.me();

      expect(account.member.email).toBe(email);
      const [session] = await fixtures.query<{
        id: string;
        device_name: string;
        app_version: string;
      }>(
        "select id, device_name, app_version from auth_session where token = $1",
        [acceptedSession],
      );
      expect(session).toEqual({
        id: account.deviceId,
        device_name: "Alex's MacBook Air",
        app_version: "0.1.0",
      });
    });
  });
});
