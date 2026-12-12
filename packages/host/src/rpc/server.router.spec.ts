import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { MessageChannel } from "node:worker_threads";

import type { INestApplicationContext } from "@nestjs/common";
import { NestFactory } from "@nestjs/core";
import { CommandBus, QueryBus } from "@nestjs/cqrs";
import { createORPCClient, ORPCError, safe } from "@orpc/client";
import { RPCLink } from "@orpc/client/message-port";
import type { ContractRouterClient } from "@orpc/contract";
import { EXCEPTION_CODES } from "@repo/core/libs/exceptions/exception.codes";
import { ArchiveService } from "@repo/core/modules/archive/archive.service";
import { DocumentService } from "@repo/core/modules/document/document.service";
import { FlowService } from "@repo/core/modules/flow/flow.service";
import { ProblemReportService } from "@repo/core/modules/problem-report/problem-report.service";
import { ScriptService } from "@repo/core/modules/script/script.service";
import { ServerService } from "@repo/core/modules/server/server.service";
import { SessionService } from "@repo/core/modules/session/session.service";
import { SyncService } from "@repo/core/modules/sync/sync.service";
import { TeamService } from "@repo/core/modules/team/team.service";
import { CONNECTED_ORGANISATION_ID } from "@repo/core/test-utils/server-testing";
import { HostModule } from "@repo/host/host.module";
import { hostRouter } from "@repo/host/rpc/host.router";
import { HostRpcServer } from "@repo/host/rpc/rpc.server";
import type { HostContract } from "@repo/sdk";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const ORG = { orgId: CONNECTED_ORGANISATION_ID };

const SILENT_KEYCHAIN = {
  encrypt: () => Promise.resolve(null),
  decrypt: () => Promise.resolve(null),
};

const TEST_SERVER = {
  answers: "ok",
  organisation: "Northwind",
  release: "0.1.0",
  protocol: 1,
  appFloor: { protocol: 1, release: "0.1.0" },
  accounts: [
    { email: "alex@northwind.dev", password: "correct-horse", role: "admin" },
  ],
  links: [
    { token: "invitation", kind: "invitation", invitedBy: "Léa Moreau" },
    { token: "reset", kind: "reset", email: "alex@northwind.dev" },
  ],
};

const OPEN_KEYCHAIN = {
  encrypt: (plain: string) => Promise.resolve(plain),
  decrypt: (cipher: string) => Promise.resolve(cipher),
};

const MEMBERS = {
  members: [
    {
      id: "marie",
      name: "Marie Dubois",
      email: "marie@northwind.dev",
      role: "owner",
      deviceCount: 2,
    },
    {
      id: "alex",
      name: "Alex Martin",
      email: "alex@northwind.dev",
      role: "admin",
      deviceCount: 2,
    },
    {
      id: "thomas",
      name: "Thomas Petit",
      email: "thomas@northwind.dev",
      role: "member",
      deviceCount: 2,
    },
  ],
  issues: { invitation: "k7Qm2x9RtVbA4nLp", reset: "Zp4cW8sJ1uYd6HqE" },
};

const INVITATION = {
  kind: "join",
  server: "https://verdikt.northwind.dev",
  token: "invitation",
} as const;

const PASSWORD = "staple-battery-horse";

const SESSION_SERVER = {
  answers: "ok",
  organisation: "Northwind",
  release: "0.1.0",
  protocol: 1,
  appFloor: { protocol: 1, release: "0.1.0" },
  accounts: [
    { email: "alex@northwind.dev", password: "correct-horse", role: "member" },
  ],
};

const CONNECT = {
  server: "verdikt.northwind.dev",
  email: "alex@northwind.dev",
  password: "correct-horse",
};

const MAC_MINI = {
  id: "mac-mini",
  name: "Mac mini (office)",
  appVersion: "0.1.0",
  signedInAt: "2026-10-14T09:00:00.000Z",
  lastActiveAt: "2026-11-11T09:00:00.000Z",
};

function asError(value: unknown): ORPCError<string, unknown> {
  if (!(value instanceof ORPCError)) {
    throw new TypeError("expected an ORPCError");
  }
  return value;
}

function codeOf(error: unknown): string {
  if (!(error instanceof ORPCError)) {
    throw new TypeError("expected an ORPCError");
  }
  return error.code;
}

describe("server access link procedures over a message port", () => {
  let directory: string;
  let scriptFile: string;
  let app: INestApplicationContext;
  let channel: MessageChannel;
  let client: ContractRouterClient<HostContract>;

  beforeEach(async () => {
    directory = await mkdtemp(join(tmpdir(), "verdikt-host-access-link-"));
    scriptFile = join(directory, "test-server.json");
    await script();
    app = await NestFactory.createApplicationContext(
      HostModule.forRoot({
        env: { VERDIKT_APP_VERSION: "0.1.0", VERDIKT_HOST_ADAPTERS: "fake" },
        run: null,
        cipher: SILENT_KEYCHAIN,
        testServerFile: scriptFile,
      }),
      { logger: false },
    );
    channel = new MessageChannel();
    new HostRpcServer(hostRouter, () => undefined).connect(channel.port2, {
      queryBus: app.get(QueryBus),
      commandBus: app.get(CommandBus),
      scripts: app.get(ScriptService),
      sessions: app.get(SessionService),
      documents: app.get(DocumentService),
      archives: app.get(ArchiveService),
      sync: app.get(SyncService),
      team: app.get(TeamService),
      flows: app.get(FlowService),
      problemReports: app.get(ProblemReportService),
    });
    const link = new RPCLink({ port: channel.port1 });
    channel.port1.start();
    client = createORPCClient(link);
  });

  afterEach(async () => {
    channel.port1.close();
    await app.close();
    await rm(directory, { recursive: true, force: true });
  });

  async function script(changes: object = {}): Promise<void> {
    await writeFile(scriptFile, JSON.stringify({ ...TEST_SERVER, ...changes }));
  }

  async function codeOfAccept(email: string | null): Promise<string> {
    const { error } = await safe(
      client.server.acceptAccessLink({ email, password: PASSWORD, name: null }),
    );
    return codeOf(error);
  }

  it("answers no access link until the page opens one", async () => {
    await expect(client.server.getAccessLink()).resolves.toEqual({
      link: null,
      suggestedName: null,
    });
  });

  it("opens an invitation, and answers what the server says of it", async () => {
    await expect(client.server.openAccessLink(INVITATION)).resolves.toEqual({
      kind: "invitation",
      server: { host: "verdikt.northwind.dev" },
    });

    await expect(client.server.getAccessLink()).resolves.toEqual({
      link: {
        kind: "invitation",
        state: "valid",
        organisation: { name: "Northwind" },
        server: { host: "verdikt.northwind.dev" },
        invitedBy: "Léa Moreau",
        email: null,
      },
      suggestedName: "Alex Martin",
    });
  });

  it("answers an unknown link, without an organisation, for an address it cannot reach", async () => {
    await expect(
      client.server.openAccessLink({
        ...INVITATION,
        kind: "reset",
        server: "http://verdikt.northwind.dev",
      }),
    ).resolves.toEqual({
      kind: "reset",
      server: { host: "http://verdikt.northwind.dev" },
    });

    await expect(client.server.getAccessLink()).resolves.toEqual({
      link: {
        kind: "reset",
        state: "unknown",
        organisation: null,
        server: { host: "http://verdikt.northwind.dev" },
        invitedBy: null,
        email: null,
      },
      suggestedName: "Alex Martin",
    });
  });

  it("accepts an invitation, then answers the connection and no longer the link", async () => {
    await client.server.openAccessLink(INVITATION);

    await expect(
      client.server.acceptAccessLink({
        email: "sam@northwind.dev",
        password: PASSWORD,
        name: "Sam Rivera",
      }),
    ).resolves.toEqual(ORG);

    await expect(client.server.get()).resolves.toMatchObject({
      connections: [
        {
          organisation: { name: "Northwind" },
          account: { email: "sam@northwind.dev", role: "member" },
        },
      ],
    });
    await expect(client.server.getAccessLink()).resolves.toEqual({
      link: null,
      suggestedName: null,
    });
  });

  it("forgets the link once dismissed", async () => {
    await client.server.openAccessLink(INVITATION);

    await expect(client.server.dismissAccessLink()).resolves.toBeNull();

    await expect(client.server.getAccessLink()).resolves.toEqual({
      link: null,
      suggestedName: null,
    });
  });

  it("refuses a password out of bounds before it reaches the server", async () => {
    await client.server.openAccessLink(INVITATION);

    const { error } = await safe(
      client.server.acceptAccessLink({
        email: null,
        password: "short",
        name: null,
      }),
    );

    expect(codeOf(error)).toBe("BAD_REQUEST");
  });

  it("refuses an empty name before it reaches the server", async () => {
    await client.server.openAccessLink(INVITATION);

    const { error } = await safe(
      client.server.acceptAccessLink({
        email: "sam@northwind.dev",
        password: PASSWORD,
        name: "   ",
      }),
    );

    expect(codeOf(error)).toBe("BAD_REQUEST");
  });

  it.each([
    {
      code: EXCEPTION_CODES.SERVER_EMAIL_REQUIRED,
      email: null,
    },
    {
      code: EXCEPTION_CODES.SERVER_EMAIL_TAKEN,
      email: "alex@northwind.dev",
    },
  ])(
    "sends $code when the server refuses the email",
    async ({ code, email }) => {
      await client.server.openAccessLink(INVITATION);

      await expect(codeOfAccept(email)).resolves.toBe(code);
    },
  );

  it("sends SERVER.ACCESS_LINK_SPENT for a link that no longer works", async () => {
    await script({
      links: [{ token: "invitation", kind: "invitation", state: "used" }],
    });
    await client.server.openAccessLink(INVITATION);

    await expect(codeOfAccept("sam@northwind.dev")).resolves.toBe(
      EXCEPTION_CODES.SERVER_ACCESS_LINK_SPENT,
    );
  });

  it.each([
    { answers: "unreachable", code: EXCEPTION_CODES.SERVER_UNREACHABLE },
    { answers: "busy", code: EXCEPTION_CODES.SERVER_TOO_MANY_ATTEMPTS },
  ])(
    "sends $code when the server does not let it look at the link",
    async ({ answers, code }) => {
      await script({ answers });
      await client.server.openAccessLink(INVITATION);

      const { error } = await safe(client.server.getAccessLink());

      expect(codeOf(error)).toBe(code);
    },
  );

  it("sends SERVER.APP_TOO_OLD when the server needs a newer app to take the link", async () => {
    await script({ appFloor: { protocol: 9, release: "0.9.0" } });
    await client.server.openAccessLink(INVITATION);

    const { error } = await safe(client.server.getAccessLink());

    expect(codeOf(error)).toBe(EXCEPTION_CODES.SERVER_APP_TOO_OLD);
  });
});

async function codeOfCall(call: () => Promise<unknown>): Promise<string> {
  const { error } = await safe(call());
  return codeOf(error);
}

describe("server member procedures over a message port", () => {
  let directory: string;
  let scriptFile: string;
  let app: INestApplicationContext;
  let channel: MessageChannel;
  let client: ContractRouterClient<HostContract>;

  async function script(changes: object = {}): Promise<void> {
    await writeFile(
      scriptFile,
      JSON.stringify({ ...TEST_SERVER, ...MEMBERS, ...changes }),
    );
  }

  beforeEach(async () => {
    directory = await mkdtemp(join(tmpdir(), "verdikt-host-members-"));
    scriptFile = join(directory, "test-server.json");
    await script();
    app = await NestFactory.createApplicationContext(
      HostModule.forRoot({
        env: { VERDIKT_APP_VERSION: "0.1.0", VERDIKT_HOST_ADAPTERS: "fake" },
        run: null,
        cipher: OPEN_KEYCHAIN,
        testServerFile: scriptFile,
      }),
      { logger: false },
    );
    channel = new MessageChannel();
    new HostRpcServer(hostRouter, () => undefined).connect(channel.port2, {
      queryBus: app.get(QueryBus),
      commandBus: app.get(CommandBus),
      scripts: app.get(ScriptService),
      sessions: app.get(SessionService),
      documents: app.get(DocumentService),
      archives: app.get(ArchiveService),
      sync: app.get(SyncService),
      team: app.get(TeamService),
      flows: app.get(FlowService),
      problemReports: app.get(ProblemReportService),
    });
    const link = new RPCLink({ port: channel.port1 });
    channel.port1.start();
    client = createORPCClient(link);
    await client.server.connect({
      server: "https://verdikt.northwind.dev",
      email: "alex@northwind.dev",
      password: "correct-horse",
    });
  });

  afterEach(async () => {
    channel.port1.close();
    await app.close();
    await rm(directory, { recursive: true, force: true });
  });

  it("lists the members, with the one who is you", async () => {
    await expect(client.server.listMembers(ORG)).resolves.toEqual({
      members: [
        {
          id: "marie",
          name: "Marie Dubois",
          email: "marie@northwind.dev",
          role: "owner",
          deviceCount: 2,
          you: false,
        },
        {
          id: "alex",
          name: "Alex Martin",
          email: "alex@northwind.dev",
          role: "admin",
          deviceCount: 2,
          you: true,
        },
        {
          id: "thomas",
          name: "Thomas Petit",
          email: "thomas@northwind.dev",
          role: "member",
          deviceCount: 2,
          you: false,
        },
      ],
    });
  });

  it("removes and resets a member, and says how many devices it signed out", async () => {
    await expect(
      client.server.resetMemberPassword({ ...ORG, memberId: "thomas" }),
    ).resolves.toEqual({ devicesSignedOut: 2 });
    await expect(
      client.server.removeMember({ ...ORG, memberId: "thomas" }),
    ).resolves.toEqual({ devicesSignedOut: 0 });
  });

  it("issues an invitation and a reset link, and revokes them", async () => {
    const invitation = await client.server.createInvitationLink(ORG);
    const reset = await client.server.createResetLink({
      ...ORG,
      memberId: "thomas",
    });

    expect(invitation).toEqual({
      id: "invitation-1",
      url: "https://verdikt.northwind.dev/invite/k7Qm2x9RtVbA4nLp",
    });
    expect(reset).toEqual({
      id: "reset-2",
      url: "https://verdikt.northwind.dev/reset/Zp4cW8sJ1uYd6HqE",
    });
    await expect(
      client.server.revokeAccessLink({ ...ORG, linkId: invitation.id }),
    ).resolves.toBeNull();
    await expect(
      client.server.revokeAccessLink({ ...ORG, linkId: "never-issued" }),
    ).resolves.toBeNull();
  });

  it("sends SERVER.MEMBER_GONE for a member already removed", async () => {
    await client.server.removeMember({ ...ORG, memberId: "thomas" });

    await expect(
      codeOfCall(() =>
        client.server.removeMember({ ...ORG, memberId: "thomas" }),
      ),
    ).resolves.toBe(EXCEPTION_CODES.SERVER_MEMBER_GONE);
  });

  it("sends SERVER.NOT_ALLOWED to an account whose role no longer manages members", async () => {
    await script({
      accounts: [
        {
          email: "alex@northwind.dev",
          password: "correct-horse",
          role: "member",
        },
      ],
    });

    await expect(
      codeOfCall(() => client.server.listMembers(ORG)),
    ).resolves.toBe(EXCEPTION_CODES.SERVER_NOT_ALLOWED);
  });
});

describe("server procedures over a message port", () => {
  let directory: string;
  let scriptFile: string;
  let app: INestApplicationContext;
  let channel: MessageChannel;
  let client: ContractRouterClient<HostContract>;

  beforeEach(async () => {
    directory = await mkdtemp(join(tmpdir(), "verdikt-host-server-"));
    scriptFile = join(directory, "test-server.json");
    await script();
    app = await NestFactory.createApplicationContext(
      HostModule.forRoot({
        env: { VERDIKT_APP_VERSION: "0.1.0", VERDIKT_HOST_ADAPTERS: "fake" },
        run: null,
        cipher: SILENT_KEYCHAIN,
        testServerFile: scriptFile,
      }),
      { logger: false },
    );
    channel = new MessageChannel();
    new HostRpcServer(hostRouter, () => undefined).connect(channel.port2, {
      queryBus: app.get(QueryBus),
      commandBus: app.get(CommandBus),
      scripts: app.get(ScriptService),
      sessions: app.get(SessionService),
      documents: app.get(DocumentService),
      archives: app.get(ArchiveService),
      sync: app.get(SyncService),
      team: app.get(TeamService),
      flows: app.get(FlowService),
      problemReports: app.get(ProblemReportService),
    });
    const link = new RPCLink({ port: channel.port1 });
    channel.port1.start();
    client = createORPCClient(link);
  });

  afterEach(async () => {
    channel.port1.close();
    await app.close();
    await rm(directory, { recursive: true, force: true });
  });

  async function script(changes: object = {}): Promise<void> {
    await writeFile(
      scriptFile,
      JSON.stringify({ ...SESSION_SERVER, ...changes }),
    );
  }

  function pokeSocketHeard(): Promise<void> {
    const server = app.get(ServerService);
    const watchPokes = server.watchPokes.bind(server);
    return new Promise((resolve) => {
      vi.spyOn(server, "watchPokes").mockImplementation(({ orgId, listener }) =>
        watchPokes({
          orgId,
          listener: {
            ...listener,
            poke: (seq) => {
              resolve();
              listener.poke(seq);
            },
          },
        }),
      );
    });
  }

  async function codeOfConnect(
    input: typeof CONNECT = CONNECT,
  ): Promise<string> {
    const { error } = await safe(client.server.connect(input));
    return asError(error).code;
  }

  it("connects, then answers server.get with the organisation, the server and the account", async () => {
    await expect(client.server.connect(CONNECT)).resolves.toEqual(ORG);

    await expect(client.server.get()).resolves.toEqual({
      connections: [
        {
          orgId: CONNECTED_ORGANISATION_ID,
          organisation: { name: "Northwind" },
          server: {
            origin: "https://verdikt.northwind.dev",
            host: "verdikt.northwind.dev",
          },
          account: { email: "alex@northwind.dev", role: "member", name: null },
          link: "reachable",
          incompatibility: null,
        },
      ],
      shown: CONNECTED_ORGANISATION_ID,
    });
  });

  it("answers through server.get that the app is too old, once a check finds it so", async () => {
    await client.server.connect(CONNECT);
    await script({ appFloor: { protocol: 9, release: "0.9.0" } });

    await client.server.check(ORG);

    await expect(client.server.get()).resolves.toMatchObject({
      connections: [
        {
          incompatibility: {
            outdated: "app",
            version: "0.1.0",
            neededVersion: "0.9.0",
          },
        },
      ],
    });
    const { error } = await safe(client.server.listDevices(ORG));
    expect(asError(error).code).toBe(EXCEPTION_CODES.SERVER_APP_TOO_OLD);
  });

  it("answers through server.get that the server is too old, once a check finds it so", async () => {
    await client.server.connect(CONNECT);
    await script({ protocol: 0, release: "0.0.1" });

    await client.server.check(ORG);

    await expect(client.server.get()).resolves.toMatchObject({
      connections: [
        {
          incompatibility: {
            outdated: "server",
            version: "0.0.1",
            neededVersion: "0.1.0",
          },
        },
      ],
    });
  });

  it("checks the server, and answers its link through server.get", async () => {
    await client.server.connect(CONNECT);
    await script({ answers: "unreachable" });

    await expect(client.server.check(ORG)).resolves.toBeNull();

    await expect(client.server.get()).resolves.toMatchObject({
      connections: [{ link: "unreachable" }],
    });
  });

  it("lists the devices, and signs one out", async () => {
    await script({ devices: [MAC_MINI] });
    await client.server.connect(CONNECT);

    await expect(client.server.listDevices(ORG)).resolves.toEqual({
      devices: [
        expect.objectContaining({ appVersion: "0.1.0", current: true }),
        { ...MAC_MINI, current: false },
      ],
    });
    await expect(
      client.server.signOutDevice({ ...ORG, deviceId: MAC_MINI.id }),
    ).resolves.toBeNull();
    await expect(client.server.listDevices(ORG)).resolves.toEqual({
      devices: [expect.objectContaining({ current: true })],
    });
  });

  it("sends SERVER.UNREACHABLE when a call gets no answer", async () => {
    await client.server.connect(CONNECT);
    await script({ answers: "unreachable" });

    const { error } = await safe(client.server.listDevices(ORG));

    expect(asError(error).code).toBe(EXCEPTION_CODES.SERVER_UNREACHABLE);
  });

  it("sends SERVER.SESSION_ENDED once the server revoked the session, and answers solo afterwards", async () => {
    const heard = pokeSocketHeard();
    await client.server.connect(CONNECT);
    await heard;
    await script({ session: "revoked" });

    const { error } = await safe(client.server.check(ORG));

    expect(asError(error).code).toBe(EXCEPTION_CODES.SERVER_SESSION_ENDED);
    await expect(client.server.get()).resolves.toEqual({
      connections: [],
      shown: null,
    });
  });

  it("refuses an address the app cannot reach safely with SERVER.ADDRESS_INVALID", async () => {
    await expect(
      codeOfConnect({ ...CONNECT, server: "http://verdikt.northwind.dev" }),
    ).resolves.toBe(EXCEPTION_CODES.SERVER_ADDRESS_INVALID);
  });

  it("refuses a wrong password with SERVER.SIGN_IN_REFUSED", async () => {
    await expect(
      codeOfConnect({ ...CONNECT, password: "wrong" }),
    ).resolves.toBe(EXCEPTION_CODES.SERVER_SIGN_IN_REFUSED);
  });

  it("refuses a malformed email before it reaches the server", async () => {
    await expect(codeOfConnect({ ...CONNECT, email: "alex" })).resolves.toBe(
      "BAD_REQUEST",
    );
  });

  it("connects with an email pasted with spaces around it", async () => {
    await expect(
      client.server.connect({ ...CONNECT, email: " alex@northwind.dev " }),
    ).resolves.toEqual(ORG);

    await expect(client.server.get()).resolves.toMatchObject({
      connections: [{ account: { email: "alex@northwind.dev" } }],
    });
  });

  it("refuses a server that needs a newer app with SERVER.APP_TOO_OLD", async () => {
    await script({ appFloor: { protocol: 9, release: "0.9.0" } });

    await expect(codeOfConnect()).resolves.toBe(
      EXCEPTION_CODES.SERVER_APP_TOO_OLD,
    );
  });

  it("refuses a server older than the app needs with SERVER.TOO_OLD", async () => {
    await script({ protocol: 0, release: "0.0.1" });

    await expect(codeOfConnect()).resolves.toBe(EXCEPTION_CODES.SERVER_TOO_OLD);
  });
});
