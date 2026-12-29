import { once } from "node:events";
import { createServer } from "node:http";

import {
  SIGN_IN_PATH,
  SIGN_IN_REFUSED_CODE,
} from "@repo/server-contract/sign-in";
import { memoryAdapter } from "better-auth/adapters/memory";
import { beforeEach, describe, expect, it } from "vitest";

import { originOf } from "~/updater/test-utils/origin-of";

import type { AuthenticationPort, OpenSession } from "./authentication.port";
import { BetterAuthAuthenticationAdapter } from "./better-auth-authentication.adapter";
import { InMemoryAuthenticationAdapter } from "./in-memory-authentication.adapter";

const SESSION: OpenSession = {
  id: "session-1",
  token: "t".repeat(32),
  credentialVersion: 2,
  member: { id: "member-1", role: "admin", credentialVersion: 3 },
};

const SETTINGS = {
  secret: "a-test-secret-long-enough-for-better-auth",
  publicUrl: "http://localhost:3000",
  log: () => {},
};

interface AuthenticationUnderTest {
  authentication: AuthenticationPort;
  open: (session: OpenSession) => void;
}

function inMemory(): AuthenticationUnderTest {
  const authentication = new InMemoryAuthenticationAdapter();
  return { authentication, open: (session) => authentication.open(session) };
}

function onBetterAuth(): AuthenticationUnderTest {
  const users: Record<string, unknown>[] = [];
  const sessions: Record<string, unknown>[] = [];
  const tables = {
    auth_user: users,
    auth_session: sessions,
    auth_account: [],
    auth_verification: [],
  };
  return {
    authentication: new BetterAuthAuthenticationAdapter({
      options: () => ({ database: memoryAdapter(tables) }),
    }),
    open: ({ id, token, credentialVersion, member }) => {
      const at = new Date();
      users.push({
        id: member.id,
        name: "Marie Dubois",
        email: "marie.dubois@example.com",
        email_verified: true,
        role: member.role,
        credential_version: member.credentialVersion,
        created_at: at,
        updated_at: at,
      });
      sessions.push({
        id,
        token,
        user_id: member.id,
        credential_version: credentialVersion,
        expires_at: new Date(at.getTime() + 24 * 60 * 60 * 1000),
        created_at: at,
        updated_at: at,
      });
    },
  };
}

describe.each([
  ["in memory", inMemory],
  ["on Better Auth", onBetterAuth],
])("authentication %s", (_name, build) => {
  let authentication: AuthenticationPort;
  let open: (session: OpenSession) => void;

  beforeEach(() => {
    ({ authentication, open } = build());
  });

  it("makes a call sent before the start wait for it", async () => {
    open(SESSION);
    const found = authentication.findSession(`Bearer ${SESSION.token}`);

    await authentication.start(SETTINGS);

    await expect(found).resolves.toEqual(SESSION);
  });

  it("finds a session by its bearer token, with its member", async () => {
    await authentication.start(SETTINGS);
    open(SESSION);

    await expect(
      authentication.findSession(`Bearer ${SESSION.token}`),
    ).resolves.toEqual(SESSION);
  });

  it.each([
    ["a token no session has", `Bearer ${"u".repeat(32)}`],
    ["another scheme", `Basic ${SESSION.token}`],
    ["a token without its scheme", SESSION.token],
  ])("finds no session for %s", async (_title, authorization) => {
    await authentication.start(SETTINGS);
    open(SESSION);

    await expect(authentication.findSession(authorization)).resolves.toBeNull();
  });

  it("no longer finds a session once it is ended", async () => {
    await authentication.start(SETTINGS);
    open(SESSION);

    await authentication.endSession(SESSION.token);

    await expect(
      authentication.findSession(`Bearer ${SESSION.token}`),
    ).resolves.toBeNull();
  });

  it("hashes the same password differently each time, without showing it", async () => {
    await authentication.start(SETTINGS);

    const first = await authentication.hashPassword("correct horse battery");
    const second = await authentication.hashPassword("correct horse battery");

    expect(first).not.toContain("correct horse battery");
    expect(second).not.toBe(first);
  });

  it("makes a new session token of 32 letters and digits each time", async () => {
    await authentication.start(SETTINGS);

    const first = await authentication.createSessionToken();
    const second = await authentication.createSessionToken();

    expect(first).toMatch(/^[a-zA-Z0-9]{32}$/u);
    expect(second).not.toBe(first);
  });

  it("refuses the sign-in of an email no member has", async () => {
    await authentication.start(SETTINGS);
    const server = createServer((request, response) => {
      void authentication.handleSignIn(request, response);
    });
    server.listen(0, "127.0.0.1");
    await once(server, "listening");
    try {
      const answer = await fetch(`${originOf(server)}${SIGN_IN_PATH}`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          email: "nobody@example.com",
          password: "correct horse battery",
        }),
      });

      expect(answer.status).toBe(401);
      await expect(answer.json()).resolves.toMatchObject({
        code: SIGN_IN_REFUSED_CODE,
      });
    } finally {
      server.closeAllConnections();
      server.close();
    }
  });
});

describe("BetterAuthAuthenticationAdapter", () => {
  it("names the fields it cannot read of a session", async () => {
    const { authentication, open } = onBetterAuth();
    await authentication.start(SETTINGS);
    open({
      ...SESSION,
      member: { ...SESSION.member, role: "guest" as "member" },
    });

    await expect(
      authentication.findSession(`Bearer ${SESSION.token}`),
    ).rejects.toThrow("a session could not be read (user.role)");
  });
});
