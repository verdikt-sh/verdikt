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
import { fakeFlowDiskOf } from "@repo/core/test-utils/flow-testing";
import { fakeTaskCreationOf } from "@repo/core/test-utils/task-creation-testing";
import { CommandQuestionFeed } from "@repo/host/command/command-question-feed";
import { CommandWrites } from "@repo/host/command/command-writes";
import { HostModule } from "@repo/host/host.module";
import { hostRouter } from "@repo/host/rpc/host.router";
import { HostRpcServer } from "@repo/host/rpc/rpc.server";
import type { HostContract } from "@repo/sdk";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

const ROOT = "/code/platform";
const TOKEN = "xoxb-planted-router-secret-6604";
const PERSONAL = { space: null };
const OPEN_KEYCHAIN = {
  encrypt: (plain: string) => Promise.resolve(plain),
  decrypt: (cipher: string) => Promise.resolve(cipher),
};
const NOTIFY_TEXT =
  "steps:\n  - run: ./scripts/notify.sh\n    secrets: [SLACK_BOT_TOKEN]\n";
const CHOICES = {
  model: "opus",
  effort: "high",
  permissionMode: "own",
  fastMode: false,
} as const;

describe("the secret routes", () => {
  let app: INestApplicationContext;
  let channel: MessageChannel;
  let client: ContractRouterClient<HostContract>;
  let repoId: string;

  beforeEach(async () => {
    app = await NestFactory.createApplicationContext(
      HostModule.forRoot({
        env: { VERDIKT_APP_VERSION: "9.9.9", VERDIKT_HOST_ADAPTERS: "fake" },
        run: null,
        cipher: OPEN_KEYCHAIN,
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
      labels: app.get(LabelService),
      costs: app.get(CostService),
      team: app.get(TeamService),
      flows: app.get(FlowService),
      tools: app.get(ToolService),
      problemReports: app.get(ProblemReportService),
      agentAccounts: app.get(AgentAccountService),
      automations: app.get(AutomationService),
    });
    channel.port1.start();
    client = createORPCClient(new RPCLink({ port: channel.port1 }));
    const tasks = fakeTaskCreationOf(app);
    tasks.git.addRepository({ root: ROOT, userName: "Ada Lovelace" });
    tasks.picker.answer(ROOT);
    repoId = (await client.repo.add())?.id ?? "";
    fakeFlowDiskOf(app).put(`${ROOT}/.verdikt/flows`, [
      { name: "notify", text: NOTIFY_TEXT },
    ]);
  });

  afterEach(async () => {
    channel.port1.close();
    await app.close();
  });

  it("refuses a value too short to mask, keeps a secret, and lists it by name with the flows that use it", async () => {
    await expect(
      client.flowSecret.set({
        from: PERSONAL,
        name: "SLACK_BOT_TOKEN",
        value: "short",
        flows: null,
        tools: [],
      }),
    ).resolves.toEqual({ state: "refused", refusal: "short" });

    await expect(
      client.flowSecret.set({
        from: PERSONAL,
        name: "SLACK_BOT_TOKEN",
        value: TOKEN,
        flows: null,
        tools: [],
      }),
    ).resolves.toEqual({ state: "set", refusal: null });

    const list = await client.flowSecret.list({ from: PERSONAL });
    expect(list).toMatchObject({
      place: "keychain",
      fileOffered: false,
      unreadable: false,
      kept: [
        {
          name: "SLACK_BOT_TOKEN",
          preview: "xoxb••••",
          flows: null,
          tools: [],
          replacedAt: null,
          usedAt: null,
          usedBy: ["notify"],
        },
      ],
      shell: [],
      flows: ["notify"],
    });
    expect(JSON.stringify(list)).not.toContain(TOKEN);
  });

  it("lists the tools a secret is limited to, and refuses a limit without any", async () => {
    const limited = {
      from: PERSONAL,
      name: "SLACK_BOT_TOKEN",
      value: TOKEN,
      flows: [],
    };

    await expect(
      client.flowSecret.set({ ...limited, tools: [] }),
    ).resolves.toEqual({ state: "refused", refusal: "flows" });
    await client.flowSecret.set({ ...limited, tools: ["videos/search"] });

    await expect(
      client.flowSecret.list({ from: PERSONAL }),
    ).resolves.toMatchObject({
      kept: [{ flows: [], tools: ["videos/search"] }],
    });
  });

  it("says before launch that a step's secret is on this device, then missing once deleted", async () => {
    fakeFlowDiskOf(app).putScripts(ROOT, {
      "scripts/notify.sh": "#!/bin/sh\n",
    });
    const launch = { repoId, prompt: "/notify the team", ...CHOICES };
    await client.flowSecret.set({
      from: PERSONAL,
      name: "SLACK_BOT_TOKEN",
      value: TOKEN,
      flows: ["notify"],
      tools: [],
    });

    await expect(client.flow.prepare(launch)).resolves.toMatchObject({
      secrets: [{ name: "SLACK_BOT_TOKEN", found: "device", ready: true }],
    });
    await expect(
      client.flowSecret.delete({ from: PERSONAL, name: "SLACK_BOT_TOKEN" }),
    ).resolves.toEqual({ deleted: true });
    await expect(client.flow.prepare(launch)).resolves.toMatchObject({
      secrets: [{ name: "SLACK_BOT_TOKEN", found: "missing", ready: false }],
    });
    await expect(
      client.flowSecret.list({ from: PERSONAL }),
    ).resolves.toMatchObject({ kept: [] });
  });

  it("keeps a common secret apart from each space's, which a step reads when its space keeps none", async () => {
    fakeFlowDiskOf(app).putScripts(ROOT, {
      "scripts/notify.sh": "#!/bin/sh\n",
    });
    const launch = { repoId, prompt: "/notify the team", ...CHOICES };
    const common = { common: true } as const;
    await client.flowSecret.set({
      from: common,
      name: "SLACK_BOT_TOKEN",
      value: TOKEN,
      flows: null,
      tools: [],
    });

    await expect(
      client.flowSecret.list({ from: common }),
    ).resolves.toMatchObject({
      kept: [{ name: "SLACK_BOT_TOKEN", orgId: null, common: true }],
    });
    await expect(
      client.flowSecret.list({ from: PERSONAL }),
    ).resolves.toMatchObject({ kept: [], shell: [] });
    await expect(client.flowSecret.listInEverySpace()).resolves.toMatchObject({
      kept: [{ name: "SLACK_BOT_TOKEN", orgId: null, common: true }],
    });
    await expect(client.flow.prepare(launch)).resolves.toMatchObject({
      secrets: [{ name: "SLACK_BOT_TOKEN", found: "device", ready: true }],
    });
    await expect(
      client.flowSecret.delete({ from: common, name: "SLACK_BOT_TOKEN" }),
    ).resolves.toEqual({ deleted: true });
    await expect(client.flow.prepare(launch)).resolves.toMatchObject({
      secrets: [{ name: "SLACK_BOT_TOKEN", found: "missing", ready: false }],
    });
  });

  it("keeps a secret of the same name apart in each organisation", async () => {
    const acme = { space: "0197a6f0-0000-7000-8000-00000000ac01" };
    const beta = { space: "0197a6f0-0000-7000-8000-00000000be01" };
    const secret = { name: "SLACK_BOT_TOKEN", flows: null, tools: [] };
    await client.flowSecret.set({ ...secret, from: acme, value: TOKEN });
    await client.flowSecret.set({
      ...secret,
      from: beta,
      value: "xoxb-beta-token-value",
    });

    await expect(
      client.flowSecret.delete({ from: acme, name: "SLACK_BOT_TOKEN" }),
    ).resolves.toEqual({ deleted: true });
    await expect(client.flowSecret.list({ from: acme })).resolves.toMatchObject(
      { kept: [] },
    );
    await expect(client.flowSecret.list({ from: beta })).resolves.toMatchObject(
      { kept: [{ name: "SLACK_BOT_TOKEN" }] },
    );
    await expect(
      client.flowSecret.list({ from: PERSONAL }),
    ).resolves.toMatchObject({ kept: [] });
    await expect(client.flowSecret.listInEverySpace()).resolves.toMatchObject({
      kept: [{ name: "SLACK_BOT_TOKEN", orgId: beta.space }],
    });
  });

  it("keeps no file of secrets on a device that has a keychain", async () => {
    await expect(client.flowSecret.keepInFile()).resolves.toEqual({
      kept: false,
    });
  });
});
