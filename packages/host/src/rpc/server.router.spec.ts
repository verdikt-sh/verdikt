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
import { AgentAccountService } from "@repo/core/modules/agent-account/agent-account.service";
import { ArchiveService } from "@repo/core/modules/archive/archive.service";
import { AutomationService } from "@repo/core/modules/automation/automation.service";
import { CommandQuestionService } from "@repo/core/modules/command-question/command-question.service";
import { CostService } from "@repo/core/modules/cost/cost.service";
import { DeviceStorageService } from "@repo/core/modules/device-storage/device-storage.service";
import { DocumentService } from "@repo/core/modules/document/document.service";
import { FlowService } from "@repo/core/modules/flow/flow.service";
import { InsightsService } from "@repo/core/modules/insights/insights.service";
import { LabelService } from "@repo/core/modules/label/label.service";
import { ProblemReportService } from "@repo/core/modules/problem-report/problem-report.service";
import { ScriptService } from "@repo/core/modules/script/script.service";
import { ServerService } from "@repo/core/modules/server/server.service";
import { SessionService } from "@repo/core/modules/session/session.service";
import { SyncService } from "@repo/core/modules/sync/sync.service";
import { TeamService } from "@repo/core/modules/team/team.service";
import { ToolService } from "@repo/core/modules/tool/tool.service";
import { CONNECTED_ORGANISATION_ID } from "@repo/core/test-utils/server-testing";
import { CommandQuestionFeed } from "@repo/host/command/command-question-feed";
import { CommandWrites } from "@repo/host/command/command-writes";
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
      commandQuestions: app.get(CommandQuestionService),
      questionFeed: new CommandQuestionFeed(app.get(CommandQuestionService)),
      commandWrites: new CommandWrites(),
      documents: app.get(DocumentService),
      archives: app.get(ArchiveService),
      sync: app.get(SyncService),
      insights: app.get(InsightsService),
      deviceStorage: app.get(DeviceStorageService),
      labels: app.get(LabelService),
      costs: app.get(CostService),
      team: app.get(TeamService),
      flows: app.get(FlowService),
      tools: app.get(ToolService),
      problemReports: app.get(ProblemReportService),
      agentAccounts: app.get(AgentAccountService),
      automations: app.get(AutomationService),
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
        server: {
          host: "verdikt.northwind.dev",
          origin: "https://verdikt.northwind.dev",
        },
        invitedBy: "Léa Moreau",
        email: null,
        copiesConversations: false,
        sendRules: null,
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
        server: { host: "http://verdikt.northwind.dev", origin: null },
        invitedBy: null,
        email: null,
        copiesConversations: false,
        sendRules: null,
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
      commandQuestions: app.get(CommandQuestionService),
      questionFeed: new CommandQuestionFeed(app.get(CommandQuestionService)),
      commandWrites: new CommandWrites(),
      documents: app.get(DocumentService),
      archives: app.get(ArchiveService),
      sync: app.get(SyncService),
      insights: app.get(InsightsService),
      deviceStorage: app.get(DeviceStorageService),
      labels: app.get(LabelService),
      costs: app.get(CostService),
      team: app.get(TeamService),
      flows: app.get(FlowService),
      tools: app.get(ToolService),
      problemReports: app.get(ProblemReportService),
      agentAccounts: app.get(AgentAccountService),
      automations: app.get(AutomationService),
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

  it("names the organization it was signed out of, with its server", async () => {
    await expect(client.server.listSignedOut()).resolves.toEqual({
      organisations: [],
    });

    await script({ session: "revoked" });
    await safe(client.server.check(ORG));

    await expect(client.server.listSignedOut()).resolves.toEqual({
      organisations: [
        {
          orgId: CONNECTED_ORGANISATION_ID,
          name: "Northwind",
          origin: "https://verdikt.northwind.dev",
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

  it("gives an admin the frictions of the organisation and the choices to filter them", async () => {
    const friction = {
      id: "friction-1",
      sentence: "The lint is slow.",
      taskTitle: null,
      repo: "billing",
      memberId: "thomas",
      memberName: "Thomas Petit",
      at: new Date().toISOString(),
    };
    await script({
      features: ["insights"],
      insights: { frictions: [friction] },
    });

    await expect(
      client.insights.frictions({
        ...ORG,
        period: "30d",
        repo: null,
        member: "thomas",
        search: "lint",
      }),
    ).resolves.toEqual({ total: 1, rows: [friction] });
    await expect(client.insights.filters(ORG)).resolves.toEqual({
      members: [
        { id: "marie", name: "Marie Dubois" },
        { id: "alex", name: "Alex Martin" },
        { id: "thomas", name: "Thomas Petit" },
      ],
      repos: ["billing"],
    });
  });

  it("streams how the storage of each connected organisation stands", async () => {
    const alert = {
      subject: "conversations",
      bytes: 9,
      limit: 10,
      percent: 90,
      perMonth: null,
      fullInDays: null,
      since: "2026-12-01T10:00:00.000Z",
      whenFull: "stop",
    };
    await script({ features: ["insights"], insights: { alerts: [alert] } });
    const stream = await client.insights.watchStorageStatus({ after: 0 });
    await stream.next();

    const told = stream.next();
    await client.server.check(ORG);

    await expect(told).resolves.toEqual({
      done: false,
      value: {
        organisations: [
          {
            ...ORG,
            storageNumber: null,
            runningOut: true,
            since: alert.since,
            detail: [alert],
            pending: [],
          },
        ],
        next: expect.any(Number),
      },
    });
    await stream.return(undefined);
  });

  it("gives an admin the figures of the conversations and of the comments", async () => {
    const conversations = {
      conversations: 2,
      tasks: 1,
      storedBytes: 1_800,
      averageBytes: 900,
      byMember: [
        {
          memberId: "thomas",
          name: "Thomas Petit",
          conversations: 2,
          tasks: 1,
          bytes: 1_800,
        },
      ],
      byRepo: [{ repo: null, conversations: 2, tasks: 1, bytes: 1_800 }],
    };
    const comments = {
      threads: 1,
      previousThreads: 2,
      comments: 3,
      open: 1,
      documents: 1,
      byMember: [
        { memberId: "thomas", name: "Thomas Petit", threads: 1, comments: 3 },
      ],
      byDocument: [
        {
          taskId: "task-1",
          taskTitle: "Fix the login",
          path: "docs/plan.md",
          repo: "billing",
          threads: 1,
          open: 1,
          lastAt: new Date().toISOString(),
        },
      ],
    };
    await script({
      features: ["insights"],
      insights: { conversations, comments },
    });
    const filters = {
      ...ORG,
      period: "30d",
      repo: null,
      member: "thomas",
    } as const;

    await expect(client.insights.conversations(filters)).resolves.toEqual(
      conversations,
    );
    await expect(client.insights.comments(filters)).resolves.toEqual(comments);
  });

  it("gives an admin the skills, the flows, the overview and the load", async () => {
    const skills = {
      skills: [
        {
          skill: "acme:review",
          level: "org",
          uses: 3,
          members: 2,
          byPerson: 1,
          byFlow: 2,
          byAgent: 0,
        },
        {
          skill: "deploy",
          level: "repo",
          uses: 1,
          members: 1,
          byPerson: 0,
          byFlow: 0,
          byAgent: 1,
        },
      ],
      flows: [
        { flow: "ship", steps: 3, starts: 2, members: 1, reachedLast: 1 },
        { flow: "fix", steps: null, starts: 1, members: 1, reachedLast: 0 },
      ],
    };
    const latest = {
      id: "0190a3c2-7b1e-7c00-8000-0000000000f1",
      sentence: "The lint is slow.",
      taskTitle: null,
      repo: "billing",
      memberId: "thomas",
      memberName: "Thomas Petit",
      at: new Date().toISOString(),
    };
    const overview = {
      tiles: {
        skillUses: { current: 4, previous: 2 },
        flowStarts: { current: 2, previous: 0 },
        frictions: { current: 1, previous: 1 },
        conversations: { current: 4, previous: 5 },
        comments: { current: 5, previous: 6 },
      },
      perDay: [
        { day: "2026-12-09", uses: 4 },
        { day: "2026-12-10", uses: 0 },
      ],
      topSkills: [{ skill: "acme:review", level: "org", uses: 3 }],
      latestFrictions: [latest],
      stored: { bytes: 4_200, disk: null },
    };
    const storage = {
      total: 4_200,
      disk: { total: 20_000, free: 15_000 },
      perMonth: 1_300,
      curve: [
        { day: "2026-12-09", bytes: 4_000 },
        { day: "2026-12-10", bytes: 4_200 },
      ],
      kinds: [
        {
          kind: "conversations",
          bytes: 4_200,
          count: 4,
          percent: 21,
          runningOut: false,
          policy: {
            keep: true,
            maxAgeDays: 90,
            afterArchiveDays: 7,
            maxBytes: 20_000,
            whenFull: "stop",
            revision: 2,
          },
          heldBytes: 900,
          canStop: true,
          pending: null,
        },
      ],
      fixedKinds: [{ kind: "costs", bytes: 300, count: 2 }],
      limit: {
        maxBytes: 9_000,
        percent: 47,
        runningOut: false,
        revision: 1,
        pending: null,
      },
      heldUntil: null,
    };
    const figures = { cpuMedian: 12.5, cpuPeak: 180, memoryPeak: 2_000_000 };
    const seen = "2026-12-10T08:00:00.000Z";
    const load = {
      sharing: [
        { memberId: "thomas", name: null, state: "shares", lastHour: seen },
      ],
      tasks: [{ taskId: "t1", title: "Checkout", repo: "billing", ...figures }],
      repos: [{ repo: "billing", ...figures }],
      byVersion: [{ version: "0.5.0", hours: 3, ...figures }],
      byCommit: [{ commit: "abc1234", hours: 2, lastSeenAt: seen, ...figures }],
    };
    await script({
      features: ["insights"],
      insights: { skills, overview, storage, load },
    });
    const filters = {
      ...ORG,
      period: "30d",
      repo: null,
      member: null,
    } as const;

    await expect(
      client.insights.skills({ ...filters, level: null, caller: "agent" }),
    ).resolves.toEqual({ ...skills, skills: skills.skills.slice(1) });
    await expect(client.insights.overview(filters)).resolves.toEqual(overview);
    await expect(client.insights.load(filters)).resolves.toEqual(load);
    await expect(
      client.insights.storage({ ...ORG, period: "90d" }),
    ).resolves.toEqual(storage);
  });

  it("lets an admin set what the server keeps, once what it deletes is confirmed", async () => {
    await script({
      features: ["insights"],
      insights: { leaving: { bytes: 1_200, count: 3 } },
    });
    const limits = {
      ...ORG,
      kind: "conversations",
      keep: true,
      maxAgeDays: 90,
      afterArchiveDays: null,
      maxBytes: null,
      whenFull: "delete",
    } as const;

    await expect(client.insights.previewStoragePolicy(limits)).resolves.toEqual(
      {
        bytes: 1_200,
        count: 3,
        revision: 1,
        heldBytes: null,
        effectiveAt: null,
      },
    );
    await expect(
      codeOfCall(() =>
        client.insights.setStoragePolicy({
          ...limits,
          confirmed: false,
          revision: 1,
        }),
      ),
    ).resolves.toBe(EXCEPTION_CODES.STORAGE_CONFIRMATION_NEEDED);
    await expect(
      client.insights.setStoragePolicy({
        ...limits,
        confirmed: true,
        revision: 1,
      }),
    ).resolves.toEqual({ revision: 2, effectiveAt: null });
    await expect(
      codeOfCall(() =>
        client.insights.setStoragePolicy({
          ...limits,
          confirmed: true,
          revision: 1,
        }),
      ),
    ).resolves.toBe(EXCEPTION_CODES.STORAGE_POLICY_CHANGED);
  });

  it("lets an admin undo a deletion that waits, and limit what the server keeps in all", async () => {
    const byMember = [{ memberId: null, name: null, bytes: 1_200, count: 3 }];
    await script({
      features: ["insights", "storage-policies"],
      insights: {
        leaving: { bytes: 1_200, count: 3 },
        breakdown: { byMember, byRepo: [], byTaskState: [] },
      },
    });
    const kind = "conversations";

    await expect(
      client.insights.setStoragePolicy({
        ...ORG,
        kind,
        keep: true,
        maxAgeDays: null,
        afterArchiveDays: 7,
        maxBytes: null,
        whenFull: "stop",
        confirmed: true,
        revision: 1,
      }),
    ).resolves.toEqual({ revision: 2, effectiveAt: expect.any(String) });
    await expect(
      client.insights.undoStoragePolicy({ ...ORG, kind, revision: 2 }),
    ).resolves.toEqual({ revision: 3, effectiveAt: null });
    await expect(
      codeOfCall(() =>
        client.insights.undoStoragePolicy({ ...ORG, kind, revision: 3 }),
      ),
    ).resolves.toBe(EXCEPTION_CODES.STORAGE_NOTHING_PENDING);
    await expect(
      client.insights.previewStorageLimit({ ...ORG, maxBytes: 9_000 }),
    ).resolves.toEqual({ bytes: 0, effectiveAt: null });
    await expect(
      client.insights.setStorageLimit({ ...ORG, maxBytes: 9_000, revision: 0 }),
    ).resolves.toEqual({ revision: 1 });
    await expect(client.insights.storageBreakdown(ORG)).resolves.toEqual({
      byMember,
      byRepo: [],
      byTaskState: [],
    });
  });

  it("tells a member the storage policies, without a size", async () => {
    const policy = {
      keep: true,
      maxAgeDays: 90,
      afterArchiveDays: null,
      maxBytes: null,
      whenFull: "delete",
    } as const;
    await script({
      features: ["insights", "storage-policies"],
      insights: {
        storage: {
          total: 4_200,
          disk: null,
          perMonth: null,
          curve: [],
          kinds: [
            {
              kind: "conversations",
              bytes: 4_200,
              count: 4,
              percent: null,
              runningOut: false,
              policy: { ...policy, revision: 1 },
              heldBytes: 0,
            },
          ],
          fixedKinds: [],
          limit: {
            maxBytes: 9_000,
            percent: 47,
            runningOut: false,
            revision: 1,
          },
        },
      },
    });

    await expect(client.insights.storagePolicies(ORG)).resolves.toEqual({
      kinds: [{ kind: "conversations", ...policy, pending: null }],
      limit: { maxBytes: 9_000, pending: null },
      heldUntil: null,
    });
  });

  it("sends SERVER.TOO_OLD for the storage policies of a server that tells members none", async () => {
    await script({ features: ["insights"] });

    await expect(
      codeOfCall(() => client.insights.storagePolicies(ORG)),
    ).resolves.toBe(EXCEPTION_CODES.SERVER_TOO_OLD);
  });

  it("sends SERVER.TOO_OLD for a storage rule the server does not know, and changes nothing", async () => {
    await script({ features: ["insights"] });

    await expect(
      codeOfCall(() =>
        client.insights.setStoragePolicy({
          ...ORG,
          kind: "conversations",
          keep: true,
          maxAgeDays: null,
          afterArchiveDays: 7,
          maxBytes: null,
          whenFull: "delete",
          confirmed: true,
          revision: 1,
        }),
      ),
    ).resolves.toBe(EXCEPTION_CODES.SERVER_TOO_OLD);
  });

  it("sends SERVER.TOO_OLD for the insights of a server that does not offer them", async () => {
    await expect(codeOfCall(() => client.insights.filters(ORG))).resolves.toBe(
      EXCEPTION_CODES.SERVER_TOO_OLD,
    );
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
      commandQuestions: app.get(CommandQuestionService),
      questionFeed: new CommandQuestionFeed(app.get(CommandQuestionService)),
      commandWrites: new CommandWrites(),
      documents: app.get(DocumentService),
      archives: app.get(ArchiveService),
      sync: app.get(SyncService),
      insights: app.get(InsightsService),
      deviceStorage: app.get(DeviceStorageService),
      labels: app.get(LabelService),
      costs: app.get(CostService),
      team: app.get(TeamService),
      flows: app.get(FlowService),
      tools: app.get(ToolService),
      problemReports: app.get(ProblemReportService),
      agentAccounts: app.get(AgentAccountService),
      automations: app.get(AutomationService),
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

  function pokeHeardAndPullsSettled(): Promise<void> {
    const server = app.get(ServerService);
    const watchPokes = server.watchPokes.bind(server);
    const pullChanges = server.pullChanges.bind(server);
    let poked = false;
    let pulled = false;
    let pulling = 0;
    return new Promise((resolve) => {
      const settleIfQuiet = () => {
        if (poked && pulled && pulling === 0) resolve();
      };
      vi.spyOn(server, "watchPokes").mockImplementation(({ orgId, listener }) =>
        watchPokes({
          orgId,
          listener: {
            ...listener,
            poke: (seq) => {
              poked = true;
              listener.poke(seq);
              setImmediate(settleIfQuiet);
            },
          },
        }),
      );
      vi.spyOn(server, "pullChanges").mockImplementation(async (input) => {
        pulling += 1;
        try {
          return await pullChanges(input);
        } finally {
          pulling -= 1;
          pulled = true;
          settleIfQuiet();
        }
      });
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
          copiesConversations: false,
          deletesConversations: false,
          membersReadInsights: false,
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
    const quiet = pokeHeardAndPullsSettled();
    await client.server.connect(CONNECT);
    await quiet;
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
