import { MessageChannel } from "node:worker_threads";

import type { INestApplicationContext } from "@nestjs/common";
import { NestFactory } from "@nestjs/core";
import { CommandBus, QueryBus } from "@nestjs/cqrs";
import { createORPCClient } from "@orpc/client";
import { RPCLink } from "@orpc/client/message-port";
import type { ContractRouterClient } from "@orpc/contract";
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
import { SessionService } from "@repo/core/modules/session/session.service";
import { SyncService } from "@repo/core/modules/sync/sync.service";
import { SystemService } from "@repo/core/modules/system/system.service";
import { TeamService } from "@repo/core/modules/team/team.service";
import { ToolService } from "@repo/core/modules/tool/tool.service";
import { CommandQuestionFeed } from "@repo/host/command/command-question-feed";
import { CommandWrites } from "@repo/host/command/command-writes";
import { HostModule } from "@repo/host/host.module";
import { hostRouter } from "@repo/host/rpc/host.router";
import { HostRpcServer } from "@repo/host/rpc/rpc.server";
import type { HostContract } from "@repo/sdk";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

const SILENT_KEYCHAIN = {
  encrypt: () => Promise.resolve(null),
  decrypt: () => Promise.resolve(null),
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
    commandQuestions: app.get(CommandQuestionService),
    questionFeed: new CommandQuestionFeed(app.get(CommandQuestionService)),
    commandWrites: new CommandWrites(),
    documents: app.get(DocumentService),
    archives: app.get(ArchiveService),
    sync: app.get(SyncService),
    insights: app.get(InsightsService),
    deviceStorage: app.get(DeviceStorageService),
    team: app.get(TeamService),
    flows: app.get(FlowService),
    tools: app.get(ToolService),
    problemReports: app.get(ProblemReportService),
    automations: app.get(AutomationService),
    agentAccounts: app.get(AgentAccountService),
    labels: app.get(LabelService),
    costs: app.get(CostService),
  });
  channel.port1.start();
  client = createORPCClient(new RPCLink({ port: channel.port1 }));
});

afterEach(async () => {
  channel.port1.close();
  await app.close();
});

describe("agentAccount over the host router", () => {
  it("lists the terminal's own account, which Personal starts with", async () => {
    const { overview } = await client.agentAccount.overview();

    expect(overview.accounts).toMatchObject([
      { id: "own", own: true, provider: "claude" },
      { id: "own-codex", own: true, provider: "codex" },
      { id: "own-grok", own: true, provider: "grok" },
    ]);
    expect(overview.spaces).toMatchObject([
      { spaceId: "personal", provider: "claude", accountId: "own" },
      { spaceId: "personal", provider: "codex", accountId: "own-codex" },
      { spaceId: "personal", provider: "grok", accountId: "own-grok" },
    ]);
    expect(overview.sessions).toEqual([]);
  });

  it("reads the sign-in of the terminal's account only when asked", async () => {
    const before = await client.agentAccount.overview();
    const after = await client.agentAccount.overview({ readsSignIns: true });

    expect(before.overview.accounts).toMatchObject([
      { state: "unknown" },
      { state: "unknown" },
      { state: "unknown" },
    ]);
    expect(after.overview.accounts[0]?.state).not.toBe("unknown");
  });

  it("streams the overview from the last one the page has", async () => {
    const { next } = await client.agentAccount.overview();
    const stream = await client.agentAccount.watchOverview({ after: next - 1 });
    const first = await stream.next();
    await stream.return();

    expect(first).toMatchObject({
      done: false,
      value: { overview: { accounts: [{ id: "own" }, {}, {}] } },
    });
  });

  it("refuses with its code to remove the terminal's own account", async () => {
    await expect(
      client.agentAccount.remove({ accountId: "own" }),
    ).rejects.toMatchObject({ code: "AGENT_ACCOUNT.OWN" });
  });

  it("refuses with its code an account it does not have, a code no sign-in waits for, and a choice nobody asked", async () => {
    const accountId = "0197a6f0-0000-7000-8000-0000000000ff";

    await expect(
      client.agentAccount.changeFacts({ spaceId: "personal", accountId }),
    ).rejects.toMatchObject({ code: "AGENT_ACCOUNT.NOT_FOUND" });
    await expect(
      client.agentAccount.enterCode({ accountId, code: "code" }),
    ).rejects.toMatchObject({ code: "AGENT_ACCOUNT.SIGN_IN_NOT_RUNNING" });
    await expect(
      client.agentAccount.chooseForSession({
        sessionId: "0190a3c2-7b1e-7c00-9000-000000000001",
        accountId: "own",
      }),
    ).rejects.toMatchObject({ code: "GENERIC.ARGUMENT_INVALID" });
  });
});
