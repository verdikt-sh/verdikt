import { MessageChannel } from "node:worker_threads";

import type { INestApplicationContext } from "@nestjs/common";
import { NestFactory } from "@nestjs/core";
import { CommandBus, QueryBus } from "@nestjs/cqrs";
import { createORPCClient } from "@orpc/client";
import { RPCLink } from "@orpc/client/message-port";
import type { ContractRouterClient } from "@orpc/contract";
import { ArchiveService } from "@repo/core/modules/archive/archive.service";
import { ClaudeAccountService } from "@repo/core/modules/claude-account/claude-account.service";
import { DocumentService } from "@repo/core/modules/document/document.service";
import { FlowService } from "@repo/core/modules/flow/flow.service";
import { InsightsService } from "@repo/core/modules/insights/insights.service";
import { ProblemReportService } from "@repo/core/modules/problem-report/problem-report.service";
import { ScriptService } from "@repo/core/modules/script/script.service";
import { SessionService } from "@repo/core/modules/session/session.service";
import { SyncService } from "@repo/core/modules/sync/sync.service";
import { SystemService } from "@repo/core/modules/system/system.service";
import { TeamService } from "@repo/core/modules/team/team.service";
import { SIGN_IN_CODE } from "@repo/core/test-utils/claude-account-testing";
import { HostModule } from "@repo/host/host.module";
import { hostRouter } from "@repo/host/rpc/host.router";
import { HostRpcServer } from "@repo/host/rpc/rpc.server";
import type { HostContract } from "@repo/sdk";
import type { SignInChange } from "@repo/sdk/claude-account";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

const SILENT_KEYCHAIN = {
  encrypt: () => Promise.resolve(null),
  decrypt: () => Promise.resolve(null),
};

const DEFAULT_ROW = {
  id: "default",
  kind: "default",
  name: null,
  state: "not-read",
  email: null,
  plan: null,
};

let app: INestApplicationContext;
let channel: MessageChannel;
let client: ContractRouterClient<HostContract>;

beforeEach(async () => {
  app = await NestFactory.createApplicationContext(
    HostModule.forRoot({
      env: { VERDIKT_APP_VERSION: "9.9.9", VERDIKT_HOST_ADAPTERS: "fake" },
      run: null,
      cipher: SILENT_KEYCHAIN,
      testServerFile: null,
    }),
    { logger: false },
  );
  app.get(SystemService).markReady();
  channel = new MessageChannel();
  const server = new HostRpcServer(hostRouter, () => undefined);
  server.connect(channel.port2, {
    queryBus: app.get(QueryBus),
    commandBus: app.get(CommandBus),
    scripts: app.get(ScriptService),
    sessions: app.get(SessionService),
    documents: app.get(DocumentService),
    archives: app.get(ArchiveService),
    sync: app.get(SyncService),
    insights: app.get(InsightsService),
    team: app.get(TeamService),
    flows: app.get(FlowService),
    problemReports: app.get(ProblemReportService),
    claudeAccounts: app.get(ClaudeAccountService),
  });
  channel.port1.start();
  client = createORPCClient(new RPCLink({ port: channel.port1 }));
});

afterEach(async () => {
  channel.port1.close();
  await app.close();
});

describe("claudeAccount over the host router", () => {
  it("lists the default account alone while none was added", async () => {
    await expect(client.claudeAccount.list()).resolves.toEqual({
      accounts: [DEFAULT_ROW],
    });
  });

  it("adds an account signing in under its trimmed name, then lists it after the default one", async () => {
    const added = await client.claudeAccount.add({ name: "  Work " });

    expect(added).toEqual({
      id: added.id,
      kind: "added",
      name: "Work",
      state: "signing-in",
      email: null,
      plan: null,
    });
    await expect(client.claudeAccount.list()).resolves.toEqual({
      accounts: [DEFAULT_ROW, added],
    });
  });

  it("renames an added account and answers it under its new name", async () => {
    const added = await client.claudeAccount.add({ name: "Work" });

    await expect(
      client.claudeAccount.rename({ accountId: added.id, name: "Client" }),
    ).resolves.toEqual({ ...added, name: "Client" });
    await expect(client.claudeAccount.list()).resolves.toEqual({
      accounts: [DEFAULT_ROW, { ...added, name: "Client" }],
    });
  });

  it("refuses to rename the default account or one this device does not hold", async () => {
    for (const accountId of [
      "default",
      "0190a3c2-7b1e-7c00-8000-00000000ffff",
    ]) {
      await expect(
        client.claudeAccount.rename({ accountId, name: "Client" }),
      ).rejects.toMatchObject({ code: "CLAUDE_ACCOUNT.NOT_FOUND" });
    }
  });

  it("refuses a blank name before any account is added", async () => {
    await expect(
      client.claudeAccount.add({ name: "   " }),
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });
    await expect(client.claudeAccount.list()).resolves.toEqual({
      accounts: [DEFAULT_ROW],
    });
  });

  it("streams a sign-in through its link to signed in once the code is pasted", async () => {
    const added = await client.claudeAccount.add({ name: "Work" });
    const changes = await client.claudeAccount.watchSignIn({
      accountId: added.id,
    });

    await expect(changes.next()).resolves.toEqual({
      done: false,
      value: {
        kind: "link",
        url: expect.stringMatching(/^https:\/\//u),
        manualUrl: expect.stringMatching(/^https:\/\//u),
      },
    });
    await expect(
      client.claudeAccount.enterSignInCode({
        accountId: added.id,
        code: SIGN_IN_CODE,
      }),
    ).resolves.toBeNull();
    const rest: SignInChange[] = [];
    for await (const change of changes) {
      rest.push(change);
    }

    expect(rest).toEqual([
      { kind: "signed-in", email: "test@verdikt.invalid", plan: "max" },
    ]);
  });

  it("cancels a sign-in, then signs in again, through the bus", async () => {
    const added = await client.claudeAccount.add({ name: "Work" });

    await expect(
      client.claudeAccount.cancelSignIn({ accountId: added.id }),
    ).resolves.toBeNull();
    await expect(client.claudeAccount.list()).resolves.toEqual({
      accounts: [DEFAULT_ROW, { ...added, state: "signed-out" }],
    });
    await expect(
      client.claudeAccount.signInAgain({ accountId: added.id }),
    ).resolves.toBeNull();
    await expect(client.claudeAccount.list()).resolves.toEqual({
      accounts: [DEFAULT_ROW, added],
    });
    await client.claudeAccount.cancelSignIn({ accountId: added.id });
  });

  it("refuses a pasted code when no sign-in runs, and a sign-in of the default account", async () => {
    const added = await client.claudeAccount.add({ name: "Work" });
    await client.claudeAccount.cancelSignIn({ accountId: added.id });

    await expect(
      client.claudeAccount.enterSignInCode({ accountId: added.id, code: "1" }),
    ).rejects.toMatchObject({
      code: "CLAUDE_ACCOUNT.SIGN_IN_NOT_RUNNING",
    });
    await expect(
      client.claudeAccount.signInAgain({ accountId: "default" }),
    ).rejects.toMatchObject({ code: "CLAUDE_ACCOUNT.NOT_FOUND" });
  });

  it("removes an added account through the bus, and refuses the default account", async () => {
    const added = await client.claudeAccount.add({ name: "Work" });

    await expect(
      client.claudeAccount.remove({ accountId: added.id }),
    ).resolves.toBeNull();
    await expect(client.claudeAccount.list()).resolves.toEqual({
      accounts: [DEFAULT_ROW],
    });
    await expect(
      client.claudeAccount.remove({ accountId: "default" }),
    ).rejects.toMatchObject({ code: "CLAUDE_ACCOUNT.NOT_FOUND" });
  });
});
