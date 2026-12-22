import { createHmac } from "node:crypto";

import type { NestExpressApplication } from "@nestjs/platform-express";
import { startPostgres } from "@repo/core/test-utils/postgres.container";
import { SERVER_API_PREFIX } from "@repo/server-contract/index";
import {
  SIGN_IN_PATH,
  SIGN_IN_REFUSED_CODE,
  signInResponseSchema,
} from "@repo/server-contract/sign-in";
import type { StartedPostgreSqlContainer } from "@testcontainers/postgresql";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { rawStatus } from "~/libs/http/raw-status";

import {
  AccountsFixtures,
  OWNER_EMAIL,
  PASSWORD,
  join,
  signIn,
} from "./accounts-fixtures";
import {
  type ServerClient,
  serverClient,
  useServerEnvironment,
} from "./server-under-test";

const PUBLIC_ORIGIN = "http://localhost:3000";

const MEMBER_EMAIL = "paul.martin@example.com";

const WAIT_MS = 5000;

const SESSION_COOKIE_NAMES = [
  "better-auth.session_token",
  "__Secure-better-auth.session_token",
];

describe("a server that takes no cookie and no sign-in from another site", () => {
  let container: StartedPostgreSqlContainer;
  let app: NestExpressApplication;
  let baseUrl: string;
  let fixtures: AccountsFixtures;
  let owner: ServerClient;
  let ownerMemberId: string;
  let ownerSessionToken: string;

  function account(headers: Record<string, string>): Promise<Response> {
    return fetch(`${baseUrl}${SERVER_API_PREFIX}/account`, { headers });
  }

  async function sessionsOf(memberId: string): Promise<number> {
    const rows = await fixtures.query(
      "select id from auth_session where user_id = $1",
      [memberId],
    );
    return rows.length;
  }

  async function signedAsBetterAuthWould(token: string): Promise<string> {
    const [setting] = await fixtures.query<{ value: string }>(
      "select value from server_setting where name = 'auth-secret'",
    );
    if (setting === undefined) {
      throw new Error("the server kept no auth secret");
    }
    const signature = createHmac("sha256", setting.value)
      .update(token)
      .digest("base64");
    return `${token}.${signature}`;
  }

  beforeAll(async () => {
    container = await startPostgres();
    useServerEnvironment(container.getConnectionUri(), {
      VERDIKT_PUBLIC_URL: PUBLIC_ORIGIN,
    });
    vi.resetModules();
    const { createApp } = await import("~/app.factory");
    const { StartupService } = await import("~/startup/startup.service");
    app = await createApp();
    await app.listen(0, "127.0.0.1");
    await app.get(StartupService).run();
    baseUrl = await app.getUrl();
    fixtures = new AccountsFixtures(container.getConnectionUri());
    const signedUp = await fixtures.signUpOwner(serverClient(baseUrl));
    ownerMemberId = signedUp.memberId;
    ownerSessionToken = signedUp.sessionToken;
    owner = serverClient(baseUrl, ownerSessionToken);
  });

  afterAll(async () => {
    await app?.close();
    await container?.stop();
  });

  it.each([
    [{ "content-length": String(1024 * 1024) }, 413],
    [{ "transfer-encoding": "chunked" }, 411],
  ])(
    "answers a sign-in whose body is sent with %o by %i, before the body arrives",
    async (headers, expected) => {
      await expect(
        rawStatus({
          port: Number(new URL(baseUrl).port),
          head: [
            `POST ${SIGN_IN_PATH} HTTP/1.1`,
            "host: 127.0.0.1",
            "content-type: application/json",
            ...Object.entries(headers).map(
              ([name, value]) => `${name}: ${value}`,
            ),
          ],
          waitMs: WAIT_MS,
        }),
      ).resolves.toBe(expected);
    },
  );

  it("signs a caller in with no cookie and no session header, and takes the cookie Better Auth would have set for no session", async () => {
    const response = await signIn({
      baseUrl,
      email: OWNER_EMAIL,
      password: PASSWORD,
    });

    expect(response.status).toBe(200);
    expect(response.headers.getSetCookie()).toEqual([]);
    expect(response.headers.has("set-auth-token")).toBe(false);
    expect(response.headers.has("access-control-expose-headers")).toBe(false);
    const { token } = signInResponseSchema.parse(await response.json());
    const asBearer = await account({ authorization: `Bearer ${token}` });
    expect(asBearer.status).toBe(200);
    const signedToken = await signedAsBetterAuthWould(token);
    const cookieValues = [signedToken, encodeURIComponent(signedToken), token];
    for (const name of SESSION_COOKIE_NAMES) {
      for (const value of cookieValues) {
        const asCookie = await account({ cookie: `${name}=${value}` });

        expect(asCookie.status).toBe(401);
        await expect(asCookie.json()).resolves.toMatchObject({
          code: "AUTH.UNAUTHORIZED",
        });
      }
    }
  });

  it.each([
    ["another site", { origin: "https://evil.example.com" }],
    ["an opaque origin", { origin: "null" }],
    ["a cross-site request with no origin", { "sec-fetch-site": "cross-site" }],
  ])(
    "refuses a sign-in from %s with 403 AUTH.ORIGIN_REFUSED, and opens no session",
    async (_name, headers) => {
      const before = await sessionsOf(ownerMemberId);

      const response = await signIn({
        baseUrl,
        email: OWNER_EMAIL,
        password: PASSWORD,
        headers,
      });

      expect(response.status).toBe(403);
      expect(response.headers.getSetCookie()).toEqual([]);
      await expect(response.json()).resolves.toMatchObject({
        defined: true,
        code: "AUTH.ORIGIN_REFUSED",
        status: 403,
      });
      await expect(sessionsOf(ownerMemberId)).resolves.toBe(before);
    },
  );

  it("signs in a page of the server's own origin, whatever cookie it sends: the member is the one of the password", async () => {
    const member = await join({ baseUrl, owner, email: MEMBER_EMAIL });
    const ownerCookies = SESSION_COOKIE_NAMES.map(
      (name) => `${name}=${ownerSessionToken}`,
    ).join("; ");

    const response = await signIn({
      baseUrl,
      email: MEMBER_EMAIL,
      password: PASSWORD,
      headers: {
        origin: PUBLIC_ORIGIN,
        "sec-fetch-site": "same-origin",
        cookie: `${ownerCookies}; better-auth.dont_remember=true`,
      },
    });

    expect(response.status).toBe(200);
    expect(response.headers.getSetCookie()).toEqual([]);
    const { token, user } = signInResponseSchema.parse(await response.json());
    expect(user).toMatchObject({ id: member.memberId, email: MEMBER_EMAIL });
    const signedIn = await account({ authorization: `Bearer ${token}` });
    await expect(signedIn.json()).resolves.toMatchObject({
      member: { id: member.memberId },
    });
  });

  it("refuses a wrong password without setting a cookie, even to a caller who holds a session cookie", async () => {
    const response = await signIn({
      baseUrl,
      email: OWNER_EMAIL,
      password: "not the right password",
      headers: {
        cookie: `better-auth.session_token=${ownerSessionToken}`,
      },
    });

    expect(response.status).toBe(401);
    expect(response.headers.getSetCookie()).toEqual([]);
    await expect(response.json()).resolves.toMatchObject({
      code: SIGN_IN_REFUSED_CODE,
    });
  });
});
