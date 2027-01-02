import {
  createServer,
  type IncomingMessage,
  type Server,
  type ServerResponse,
} from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { setFlagsFromString } from "node:v8";
import { runInNewContext } from "node:vm";

import { CqrsModule } from "@nestjs/cqrs";
import { CoreSecretStoreModule } from "@repo/core/modules/secret-store/secret-store.module";
import { FakeServerApiAdapter } from "@repo/core/modules/server/adapters/server-api/fake-server-api.adapter";
import { HttpServerApiAdapter } from "@repo/core/modules/server/adapters/server-api/http-server-api.adapter";
import { SERVER_API_PORT } from "@repo/core/modules/server/adapters/server-api/server-api.port";
import { CoreServerModule } from "@repo/core/modules/server/server.module";
import { createCoreTestingModule } from "@repo/core/test-utils/core-testing";
import { InMemoryDatabaseDialectAdapter } from "@repo/core/test-utils/fake-adapters";
import { withoutComputerName } from "@repo/core/test-utils/server-testing";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

const TOKEN = "s3cr3t-session-token";

const SESSION_PATH = "/api/v1/account";

const LINK_TOKEN = "k7Qm2x9RtVbA4nLpk7Qm2x9RtVbA4nLpk7Qm2x9RtVb";

type Answer = (request: IncomingMessage, response: ServerResponse) => void;

const OPEN = {
  encrypt: (plain: string) => Promise.resolve(plain),
  decrypt: (cipher: string) => Promise.resolve(cipher),
};

function json(status: number, body: unknown): Answer {
  return (_request, response) => {
    response.writeHead(status, { "content-type": "application/json" });
    response.end(JSON.stringify(body));
  };
}

const ACCOUNT = {
  member: {
    id: "m1",
    name: "alex",
    email: "alex@northwind.dev",
    role: "owner",
  },
  organization: { id: "o1", name: "Northwind" },
  server: { url: "http://127.0.0.1" },
  deviceId: "d1",
};

class Warnings {
  public readonly lines: { message: string; fields: unknown }[] = [];

  public warn(message: string, fields?: unknown): void {
    this.lines.push({ message, fields: fields ?? null });
  }
}

function documentOf(size: number) {
  return {
    hash: "a".repeat(64),
    kind: "markdown" as const,
    bytes: new Uint8Array(size).fill(97),
  };
}

const LONG_CALL_MS = 60_000;
const SHORT_CALL_MS = 300;

const UPLOAD_THAT_FITS = documentOf(128 * 1024);

function readingOf(api: HttpServerApiAdapter, origin: string) {
  return api.documents.read(
    { origin, token: TOKEN },
    "0190a3c2-7b1e-7c00-8000-0000000000d1",
  );
}

function collectGarbage(): void {
  setFlagsFromString("--expose-gc");
  const collect: unknown = runInNewContext("gc");
  if (typeof collect !== "function") {
    throw new TypeError("This Node cannot collect garbage on demand");
  }
  Reflect.apply(collect, undefined, []);
}

describe("HttpServerApiAdapter on the wire", () => {
  let server: Server;
  let origin: string;
  let answer: Answer;
  let seen: IncomingMessage[];
  let warnings: Warnings;
  let api: HttpServerApiAdapter;

  beforeEach(async () => {
    seen = [];
    answer = json(200, {});
    server = createServer((request, response) => {
      seen.push(request);
      answer(request, response);
    });
    await new Promise<void>((resolve) => {
      server.listen(0, "127.0.0.1", resolve);
    });
    origin = `http://127.0.0.1:${String((server.address() as AddressInfo).port)}`;
    warnings = new Warnings();
    api = new HttpServerApiAdapter({
      logger: warnings,
      timeoutMs: LONG_CALL_MS,
    });
  });

  afterEach(async () => {
    server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
  });

  it("calls the session's server with its token as a bearer", async () => {
    answer = json(200, ACCOUNT);

    await expect(api.me({ origin, token: TOKEN })).resolves.toEqual({
      ok: true,
      value: {
        organisation: "Northwind",
        organisationId: "o1",
        memberId: "m1",
        email: "alex@northwind.dev",
        role: "owner",
        documents: null,
      },
    });
    expect(seen[0]?.url).toBe(SESSION_PATH);
    expect(seen[0]?.headers.authorization).toBe(`Bearer ${TOKEN}`);
  });

  it("takes a deletion of conversation copies the server failed at as unfinished, not as a server out of reach", async () => {
    answer = json(500, { code: "INTERNAL_SERVER_ERROR", status: 500 });

    await expect(
      api.conversationUploads.deleteCopies(
        { origin, token: TOKEN },
        "0190a3c2-7b1e-7c00-8000-0000000000d1",
      ),
    ).resolves.toEqual({
      ok: false,
      failure: "refused",
      reason: "unfinished",
    });
    expect(seen[0]?.url).toBe("/api/v1/conversations/delete");
  });

  it("takes the document settings the server announces for its organisation", async () => {
    answer = json(200, {
      ...ACCOUNT,
      organization: {
        ...ACCOUNT.organization,
        documents: { keptKinds: ["markdown", "pdf"], maxBytes: 1024 },
      },
    });

    await expect(api.me({ origin, token: TOKEN })).resolves.toMatchObject({
      ok: true,
      value: {
        documents: { keptKinds: ["markdown", "html", "pdf"], maxBytes: 1024 },
      },
    });
  });

  it("reads the document settings of a later server, leaving out a kind it does not know and keeping a limit above its own ceiling", async () => {
    const limit = 500 * 1024 * 1024;
    answer = json(200, {
      ...ACCOUNT,
      organization: {
        ...ACCOUNT.organization,
        documents: {
          keptKinds: ["markdown", "html", "video"],
          maxBytes: limit,
        },
      },
    });

    await expect(api.me({ origin, token: TOKEN })).resolves.toMatchObject({
      ok: true,
      value: {
        documents: { keptKinds: ["markdown", "html"], maxBytes: limit },
      },
    });
  });

  it("says the organisation id is unknown when the server does not send it", async () => {
    answer = json(200, { ...ACCOUNT, organization: { name: "Northwind" } });

    await expect(api.me({ origin, token: TOKEN })).resolves.toMatchObject({
      ok: true,
      value: { organisationId: null, memberId: "m1" },
    });
  });

  it("pulls from a server too old to number its storage alerts", async () => {
    answer = json(200, {
      changes: [],
      cursor: 4,
      reached: 4,
      more: false,
      directory: null,
    });

    await expect(
      api.pullChanges({ origin, token: TOKEN }, { after: 0, limit: 10 }),
    ).resolves.toEqual({
      ok: true,
      value: {
        changes: [],
        cursor: 4,
        reached: 4,
        more: false,
        directory: null,
        storage: null,
        history: null,
      },
    });
  });

  it("signs in to an older server that still publishes a plugin repository, and leaves it out", async () => {
    answer = json(200, {
      ...ACCOUNT,
      organization: {
        id: "o1",
        name: "Northwind",
        pluginRepository: "northwind/agent-skills",
      },
    });

    const signedIn = await api.me({ origin, token: TOKEN });

    expect(signedIn).toMatchObject({
      ok: true,
      value: { organisation: "Northwind", organisationId: "o1" },
    });
    expect(JSON.stringify(signedIn)).not.toContain("agent-skills");
  });

  it("says unreachable when nothing listens on the port", async () => {
    const gone = createServer();
    await new Promise<void>((resolve) => {
      gone.listen(0, "127.0.0.1", resolve);
    });
    const closed = `http://127.0.0.1:${String((gone.address() as AddressInfo).port)}`;
    await new Promise((resolve) => gone.close(resolve));

    await expect(api.compatibility(closed)).resolves.toEqual({
      ok: false,
      failure: "unreachable",
    });
    expect(warnings.lines).toEqual([]);
  });

  it("gives up after its time limit and says unreachable", async () => {
    api = new HttpServerApiAdapter({
      logger: warnings,
      timeoutMs: SHORT_CALL_MS,
    });
    answer = () => undefined;

    await expect(api.compatibility(origin)).resolves.toEqual({
      ok: false,
      failure: "unreachable",
    });
  });

  it("says unreachable, without a warning, while the server migrates", async () => {
    answer = json(503, {
      defined: true,
      code: "SERVER.MIGRATING",
      status: 503,
      message: "migrating",
      data: { retryAfterSeconds: 2 },
    });

    await expect(api.me({ origin, token: TOKEN })).resolves.toEqual({
      ok: false,
      failure: "unreachable",
    });
    expect(warnings.lines).toEqual([]);
  });

  it("says unreachable, with a warning, on another server error", async () => {
    answer = json(500, { code: "INTERNAL_SERVER_ERROR", status: 500 });

    await expect(api.listDevices({ origin, token: TOKEN })).resolves.toEqual({
      ok: false,
      failure: "unreachable",
      cause: "error",
    });
    expect(warnings.lines).toHaveLength(1);
  });

  it("says unreachable, with a warning, on a body it cannot read", async () => {
    answer = (_request, response) => {
      response.writeHead(200, { "content-type": "application/json" });
      response.end("{ half");
    };

    await expect(api.compatibility(origin)).resolves.toEqual({
      ok: false,
      failure: "unreachable",
      cause: "error",
    });
    expect(warnings.lines).toHaveLength(1);
  });

  it("says unreachable, with a warning, on an answer outside the contract", async () => {
    answer = json(200, { server: { version: 3 } });

    await expect(api.compatibility(origin)).resolves.toEqual({
      ok: false,
      failure: "unreachable",
      cause: "error",
    });
    expect(warnings.lines).toHaveLength(1);
  });

  it("says unreachable, with a warning, on a status the contract does not declare", async () => {
    answer = (_request, response) => {
      response.writeHead(418, { "content-type": "text/html" });
      response.end("<p>no</p>");
    };

    await expect(api.listDevices({ origin, token: TOKEN })).resolves.toEqual({
      ok: false,
      failure: "unreachable",
      cause: "rejected",
    });
    expect(warnings.lines).toHaveLength(1);
  });

  it("says unreachable, without a warning, on a not found whose body is not the server's", async () => {
    answer = (_request, response) => {
      response.writeHead(404, { "content-type": "text/html" });
      response.end("<p>Tunnel not found</p>");
    };

    await expect(api.listDevices({ origin, token: TOKEN })).resolves.toEqual({
      ok: false,
      failure: "unreachable",
    });
    expect(warnings.lines).toEqual([]);
  });

  it("says unreachable, without a warning, on a not found a tunnel's edge marks as its own", async () => {
    answer = (_request, response) => {
      response.writeHead(404, {
        "content-type": "application/json",
        "ngrok-error-code": "ERR_NGROK_3200",
      });
      response.end(
        JSON.stringify({
          defined: false,
          code: "NOT_FOUND",
          status: 404,
          message: "offline",
        }),
      );
    };

    await expect(api.listDevices({ origin, token: TOKEN })).resolves.toEqual({
      ok: false,
      failure: "unreachable",
    });
    expect(warnings.lines).toEqual([]);
  });

  it("says unreachable, without a warning, on a not found of the compatibility route, which a server always answers", async () => {
    answer = json(404, {
      defined: false,
      code: "NOT_FOUND",
      status: 404,
      message: "Not found",
    });

    await expect(api.compatibility(origin)).resolves.toEqual({
      ok: false,
      failure: "unreachable",
    });
    expect(warnings.lines).toEqual([]);
  });

  it("says unauthorized when the server no longer knows the session", async () => {
    answer = json(401, {
      defined: true,
      code: "AUTH.UNAUTHORIZED",
      status: 401,
      message: "Sign in",
    });

    await expect(api.me({ origin, token: TOKEN })).resolves.toEqual({
      ok: false,
      failure: "unauthorized",
    });
  });

  it("sends the device to the sign-in, and reads its token", async () => {
    answer = json(200, {
      token: TOKEN,
      user: { id: "m1", name: "alex", email: "alex@northwind.dev" },
    });

    await expect(
      api.signIn(origin, {
        email: "alex@northwind.dev",
        password: "correct-horse-battery",
        deviceName: "Alex’s MacBook",
        appVersion: "0.1.0",
      }),
    ).resolves.toEqual({ ok: true, value: { token: TOKEN } });
    expect(seen[0]?.url).toBe("/api/auth/sign-in/email");
    expect(seen[0]?.headers["x-verdikt-device-name"]).toBe(
      encodeURIComponent("Alex’s MacBook"),
    );
    expect(seen[0]?.headers["x-verdikt-app-version"]).toBe("0.1.0");
  });

  it.each([
    {
      refused: "a wrong password",
      status: 401,
      body: { code: "INVALID_EMAIL_OR_PASSWORD" },
      reason: "credentials",
    },
    {
      refused: "an unknown account",
      status: 401,
      body: { code: "INVALID_EMAIL_OR_PASSWORD" },
      reason: "credentials",
    },
    {
      refused: "a malformed email",
      status: 400,
      body: { code: "INVALID_EMAIL", message: "Invalid email" },
      reason: "email-invalid",
    },
    {
      refused: "any other bad request",
      status: 400,
      body: { code: "VALIDATION_ERROR", message: "Invalid body" },
      reason: "bad-request",
    },
    {
      refused: "too many sign-ins",
      status: 429,
      body: { message: "Too many requests" },
      reason: "busy",
    },
  ])("refuses $refused with its reason", async ({ status, body, reason }) => {
    answer = json(status, body);

    await expect(
      api.signIn(origin, {
        email: "alex@northwind.dev",
        password: "wrong",
        deviceName: "Mac",
        appVersion: "0.1.0",
      }),
    ).resolves.toMatchObject({ ok: false, failure: "refused", reason });
  });

  it("says unreachable, without a warning, on a not found of the sign-in, which a server always answers", async () => {
    answer = (_request, response) => {
      response.writeHead(404, { "content-type": "text/html" });
      response.end("<p>Tunnel not found</p>");
    };

    await expect(
      api.signIn(origin, {
        email: "alex@northwind.dev",
        password: "correct-horse-battery",
        deviceName: "Mac",
        appVersion: "0.1.0",
      }),
    ).resolves.toEqual({ ok: false, failure: "unreachable" });
    expect(warnings.lines).toEqual([]);
  });

  it("logs a sign-in refusal it does not expect, with its status and code", async () => {
    answer = json(400, { code: "VALIDATION_ERROR", message: "Invalid body" });

    await api.signIn(origin, {
      email: "alex@northwind.dev",
      password: "correct-horse-battery",
      deviceName: "Mac",
      appVersion: "0.1.0",
    });

    expect(warnings.lines).toEqual([
      {
        message: "the server gave an answer the app does not expect",
        fields: { procedure: "sign-in", status: 400, code: "VALIDATION_ERROR" },
      },
    ]);
  });

  it("logs no expected sign-in refusal", async () => {
    answer = json(400, { code: "INVALID_EMAIL", message: "Invalid email" });
    await api.signIn(origin, {
      email: "alex",
      password: "correct-horse-battery",
      deviceName: "Mac",
      appVersion: "0.1.0",
    });
    answer = json(401, { code: "INVALID_EMAIL_OR_PASSWORD" });
    await api.signIn(origin, {
      email: "alex@northwind.dev",
      password: "wrong",
      deviceName: "Mac",
      appVersion: "0.1.0",
    });

    expect(warnings.lines).toEqual([]);
  });

  it("refuses any call as busy when the server limits its rate, and says how long it asked to wait", async () => {
    answer = json(429, {
      defined: true,
      code: "SERVER.RATE_LIMITED",
      status: 429,
      message: "Too many attempts",
      data: { retryAfterSeconds: 2 },
    });

    await expect(api.listDevices({ origin, token: TOKEN })).resolves.toEqual({
      ok: false,
      failure: "refused",
      reason: "busy",
      retryAfterMs: 2_000,
    });
    await expect(api.compatibility(origin)).resolves.toEqual({
      ok: false,
      failure: "refused",
      reason: "busy",
      retryAfterMs: 2_000,
    });
    expect(warnings.lines).toEqual([]);
  });

  it("signs another device out, and says when it is already gone", async () => {
    answer = json(200, ACCOUNT);
    const signOut = api.signOutDevice({ origin, token: TOKEN }, "d2");
    await expect(signOut).resolves.toEqual({ ok: true, value: null });

    answer = json(404, {
      defined: true,
      code: "DEVICE.NOT_FOUND",
      status: 404,
      message: "gone",
    });
    await expect(
      api.signOutDevice({ origin, token: TOKEN }, "d2"),
    ).resolves.toEqual({
      ok: false,
      failure: "refused",
      reason: "device-gone",
    });
  });

  it("signs its own device out through the account's device", async () => {
    answer = (request, response) => {
      json(200, request.url === SESSION_PATH ? ACCOUNT : {})(request, response);
    };

    await expect(api.signOut({ origin, token: TOKEN })).resolves.toEqual({
      ok: true,
      value: null,
    });
    expect(seen.map(({ url }) => url)).toEqual([
      SESSION_PATH,
      "/api/v1/devices/sign-out",
    ]);
  });

  it.each([
    {
      when: "its device is already gone",
      status: 404,
      code: "DEVICE.NOT_FOUND",
      expected: { ok: true, value: null },
    },
    {
      when: "the server is busy",
      status: 429,
      code: "SERVER.RATE_LIMITED",
      expected: {
        ok: false,
        failure: "refused",
        reason: "busy",
        retryAfterMs: null,
      },
    },
  ])(
    "signs its own device out only as far as the server says when $when",
    async ({ status, code, expected }) => {
      answer = (request, response) => {
        json(
          request.url === SESSION_PATH ? 200 : status,
          request.url === SESSION_PATH
            ? ACCOUNT
            : { defined: true, code, status, message: code },
        )(request, response);
      };

      await expect(api.signOut({ origin, token: TOKEN })).resolves.toEqual(
        expected,
      );
    },
  );

  it("says a link the contract refuses is unknown", async () => {
    answer = json(400, {
      defined: false,
      code: "BAD_REQUEST",
      status: 400,
      message: "Input validation failed",
    });

    await expect(api.inspectAccessLink(origin, "short")).resolves.toEqual({
      ok: false,
      failure: "refused",
      reason: "link-unknown",
    });
    expect(warnings.lines).toEqual([]);
  });

  it("accepts a link without an email it was not given, and reads the session token", async () => {
    const bodies: unknown[] = [];
    answer = (request, response) => {
      const chunks: Buffer[] = [];
      request.on("data", (chunk: Buffer) => chunks.push(chunk));
      request.on("end", () => {
        bodies.push(JSON.parse(Buffer.concat(chunks).toString("utf8")));
        json(200, {
          sessionToken: TOKEN,
          expiresAt: "2027-02-13T09:00:00.000Z",
          member: ACCOUNT.member,
        })(request, response);
      });
    };

    await expect(
      api.acceptAccessLink(origin, {
        token: LINK_TOKEN,
        email: null,
        password: "correct-horse-battery",
        deviceName: "Mac",
        appVersion: "0.1.0",
        name: null,
      }),
    ).resolves.toEqual({ ok: true, value: { token: TOKEN } });
    expect(seen[0]?.url).toBe("/api/v1/links/accept");
    expect(bodies).toEqual([
      {
        token: LINK_TOKEN,
        password: "correct-horse-battery",
        deviceName: "Mac",
        appVersion: "0.1.0",
      },
    ]);
  });

  it.each([
    { code: "LINK.USED", status: 409, reason: "link-used" },
    { code: "LINK.EXPIRED", status: 410, reason: "link-expired" },
    { code: "MEMBER.EMAIL_TAKEN", status: 409, reason: "email-taken" },
    { code: "MEMBER.EMAIL_REQUIRED", status: 400, reason: "email-required" },
    { code: "BAD_REQUEST", status: 400, reason: "email-required" },
  ])(
    "refuses to accept a link on $code with its reason",
    async ({ code, status, reason }) => {
      answer = json(status, { defined: true, code, status, message: code });

      await expect(
        api.acceptAccessLink(origin, {
          token: LINK_TOKEN,
          email: "not-an-email",
          password: "correct-horse-battery",
          deviceName: "Mac",
          appVersion: "0.1.0",
          name: null,
        }),
      ).resolves.toEqual({ ok: false, failure: "refused", reason });
    },
  );

  it.each([
    {
      call: "lists the members",
      send: () => api.listMembers({ origin, token: TOKEN }),
      code: "AUTH.FORBIDDEN",
      status: 403,
      reason: "forbidden",
    },
    {
      call: "issues an invitation",
      send: () => api.createInvitationLink({ origin, token: TOKEN }),
      code: "AUTH.FORBIDDEN",
      status: 403,
      reason: "forbidden",
    },
    {
      call: "removes a member",
      send: () => api.removeMember({ origin, token: TOKEN }, "m2"),
      code: "MEMBER.PROTECTED",
      status: 403,
      reason: "forbidden",
    },
    {
      call: "removes a member",
      send: () => api.removeMember({ origin, token: TOKEN }, "m2"),
      code: "MEMBER.NOT_FOUND",
      status: 404,
      reason: "member-gone",
    },
    {
      call: "resets a member's password",
      send: () => api.resetMemberPassword({ origin, token: TOKEN }, "m2"),
      code: "AUTH.FORBIDDEN",
      status: 403,
      reason: "forbidden",
    },
    {
      call: "issues a reset link",
      send: () => api.createResetLink({ origin, token: TOKEN }, "m2"),
      code: "MEMBER.NOT_FOUND",
      status: 404,
      reason: "member-gone",
    },
    {
      call: "revokes a link",
      send: () => api.revokeAccessLink({ origin, token: TOKEN }, "l1"),
      code: "LINK.NOT_FOUND",
      status: 404,
      reason: "link-unknown",
    },
    {
      call: "revokes a link",
      send: () => api.revokeAccessLink({ origin, token: TOKEN }, "l1"),
      code: "AUTH.FORBIDDEN",
      status: 403,
      reason: "forbidden",
    },
  ])(
    "refuses when it $call on $code, with its reason and no warning",
    async ({ send, code, status, reason }) => {
      answer = json(status, { defined: true, code, status, message: code });

      await expect(send()).resolves.toEqual({
        ok: false,
        failure: "refused",
        reason,
      });
      expect(warnings.lines).toEqual([]);
    },
  );

  it("fails every call as an unexpected error when its client cannot be loaded, and loads it again next time", async () => {
    const attempts: number[] = [];
    const broken = new HttpServerApiAdapter({
      logger: warnings,
      loadClient: () => {
        attempts.push(attempts.length);
        return Promise.reject(new Error("chunk missing"));
      },
    });
    const session = { origin, token: TOKEN };
    const unloaded = "The server client could not be loaded";

    await expect(broken.compatibility(origin)).rejects.toThrow(unloaded);
    await expect(
      broken.signIn(origin, {
        email: "alex@northwind.dev",
        password: "correct-horse-battery",
        deviceName: "Mac",
        appVersion: "0.1.0",
      }),
    ).rejects.toThrow(unloaded);
    await expect(broken.signOut(session)).rejects.toThrow(unloaded);
    expect(attempts).toHaveLength(3);
    expect(seen).toEqual([]);
  });

  describe("a document that takes longer to send than a call may last", () => {
    const LONGER_THAN_A_CALL_MS = 500;

    beforeEach(() => {
      api = new HttpServerApiAdapter({
        logger: warnings,
        timeoutMs: SHORT_CALL_MS,
      });
      const done = json(200, {});
      answer = (request, response) => {
        setTimeout(() => {
          done(request, response);
        }, LONGER_THAN_A_CALL_MS);
      };
    });

    it("arrives when its size gives it the time", async () => {
      await expect(
        api.documents.put({ origin, token: TOKEN }, UPLOAD_THAT_FITS),
      ).resolves.toEqual({
        ok: true,
        value: null,
      });
    });

    it("is told as a call that lasted too long when it is too small for that time", async () => {
      await expect(
        api.documents.put({ origin, token: TOKEN }, documentOf(1)),
      ).resolves.toEqual({
        ok: false,
        failure: "unreachable",
        cause: "timeout",
      });
    });

    it("ends at once when the sync stops", async () => {
      const stop = new AbortController();
      const sent = api.documents.put(
        { origin, token: TOKEN },
        { ...UPLOAD_THAT_FITS, signal: stop.signal },
      );
      stop.abort();

      await expect(sent).resolves.toEqual({
        ok: false,
        failure: "unreachable",
        cause: "stopped",
      });
    });
  });

  it("gives a chunk of a conversation the time its size needs", async () => {
    const done = json(200, {});
    answer = (request, response) => {
      setTimeout(() => {
        done(request, response);
      }, 500);
    };

    await expect(
      api.conversationUploads.putChunk(
        { origin, token: TOKEN },
        {
          copyId: "0190a3c2-7b1e-7c00-8000-0000000000c1",
          conversationId: "0190a3c2-7b1e-7c00-8000-0000000000c2",
          sessionId: "0190a3c2-7b1e-7c00-8000-0000000000c3",
          taskId: "0190a3c2-7b1e-7c00-8000-0000000000c4",
          seq: 0,
          start: 0,
          hash: "a".repeat(64),
          gzip: new Uint8Array(128 * 1024),
        },
      ),
    ).resolves.toEqual({ ok: true, value: null });
  });

  describe("an answer longer to read than a call may last", () => {
    const PARTS = 8;
    const PART_EVERY_MS = 100;
    const PART = "x".repeat(1024);

    let closed: Promise<void>;

    function documentInParts(sent: number): Answer {
      return (_request, response) => {
        response.writeHead(200, {
          "content-type": "application/octet-stream",
          "content-disposition": 'attachment; filename="document"',
          "x-content-type-options": "nosniff",
          "cache-control": "no-store",
          "x-verdikt-document-type": "image",
          "content-length": String(PARTS * PART.length),
        });
        response.flushHeaders();
        closed = new Promise((resolve) => {
          response.once("close", resolve);
        });
        void (async () => {
          for (let part = 0; part < sent; part += 1) {
            response.write(PART);
            await sleep(PART_EVERY_MS);
          }
          if (sent === PARTS) {
            response.end();
          }
        })();
      };
    }

    it.each([{ collected: false }, { collected: true }])(
      "arrives while its bytes keep coming (garbage collected: $collected)",
      async ({ collected }) => {
        answer = documentInParts(PARTS);
        const reading = readingOf(api, origin);
        await sleep(200);
        if (collected) {
          collectGarbage();
        }

        const outcome = await reading;
        expect(outcome).toMatchObject({ ok: true, value: { kind: "image" } });
        expect(outcome.ok && outcome.value.bytes.byteLength).toBe(
          PARTS * PART.length,
        );
      },
    );

    it.each([
      { when: "after the headers", sent: 0 },
      { when: "in the middle", sent: 2 },
    ])(
      "is given up when the server goes silent $when, even once garbage is collected",
      async ({ sent }) => {
        answer = documentInParts(sent);
        const reading = readingOf(api, origin);
        await sleep(200);
        collectGarbage();

        await expect(reading).resolves.toEqual({
          ok: false,
          failure: "unreachable",
        });
        await closed;
      },
    );

    it("ends at once when the sync stops, even once garbage is collected", async () => {
      answer = documentInParts(PARTS);
      const stop = new AbortController();
      const pulling = api.pullChanges(
        { origin, token: TOKEN },
        { after: 0, limit: 10, signal: stop.signal },
      );
      await sleep(200);
      collectGarbage();
      stop.abort();

      await expect(pulling).resolves.toEqual({
        ok: false,
        failure: "unreachable",
        cause: "stopped",
      });
      await closed;
    });
  });

  it("never writes a token in its warnings", async () => {
    answer = json(500, { code: "INTERNAL_SERVER_ERROR", status: 500 });
    await api.me({ origin, token: TOKEN });
    answer = json(200, { token: TOKEN });
    await api.signIn(origin, {
      email: "alex@northwind.dev",
      password: "correct-horse-battery",
      deviceName: "Mac",
      appVersion: "0.1.0",
    });

    expect(warnings.lines).toHaveLength(2);
    expect(JSON.stringify(warnings.lines)).not.toContain(TOKEN);
  });
});

async function adapterIn(
  env: Record<string, string>,
  scriptFile: string | null,
) {
  const { module } = await createCoreTestingModule({
    dialect: new InMemoryDatabaseDialectAdapter(),
    env: {
      VERDIKT_DB_PATH: join(tmpdir(), "verdikt-unused", "app.db"),
      ...env,
    },
    imports: [
      CqrsModule.forRoot(),
      CoreSecretStoreModule.forRoot({ cipher: OPEN }),
      CoreServerModule.forRoot({ scriptFile }),
    ],
    overrides: withoutComputerName(),
  });
  const adapter: unknown = module.get(SERVER_API_PORT);
  await module.close();
  return adapter;
}

describe("CoreServerModule chooses the server API adapter", () => {
  it("calls the real server in native mode without a test script", async () => {
    await expect(
      adapterIn({ VERDIKT_HOST_ADAPTERS: "native" }, null),
    ).resolves.toBeInstanceOf(HttpServerApiAdapter);
  });

  it("keeps the fake in fake mode", async () => {
    await expect(
      adapterIn({ VERDIKT_HOST_ADAPTERS: "fake" }, null),
    ).resolves.toBeInstanceOf(FakeServerApiAdapter);
  });

  it("keeps the fake when a test script drives it", async () => {
    await expect(
      adapterIn({ VERDIKT_HOST_ADAPTERS: "native" }, "/tmp/test-server.json"),
    ).resolves.toBeInstanceOf(FakeServerApiAdapter);
  });
});
