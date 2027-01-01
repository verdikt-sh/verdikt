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
import { fakeFlowDiskOf } from "@repo/core/test-utils/flow-testing";
import { fakeMcpOf } from "@repo/core/test-utils/mcp-testing";
import { fakeSkillDiskOf } from "@repo/core/test-utils/skill-testing";
import { fakeTaskCreationOf } from "@repo/core/test-utils/task-creation-testing";
import { CommandQuestionFeed } from "@repo/host/command/command-question-feed";
import { CommandWrites } from "@repo/host/command/command-writes";
import { HostModule } from "@repo/host/host.module";
import { hostRouter } from "@repo/host/rpc/host.router";
import { HostRpcServer } from "@repo/host/rpc/rpc.server";
import type { HostContract } from "@repo/sdk";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const ROOT = "/code/platform";
const OPEN_KEYCHAIN = {
  encrypt: (plain: string) => Promise.resolve(plain),
  decrypt: (cipher: string) => Promise.resolve(cipher),
};
const MCP_FILE = "servers:\n  linear:\n    url: https://mcp.linear.app/mcp\n";
const TRIAGE_TEXT = "steps:\n  - skill: research\n    mcp: [linear]\n";
const CHOICES = {
  model: "opus",
  effort: "high",
  permissionMode: "own",
  fastMode: false,
} as const;

describe("the sign-in routes", () => {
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
    channel.port1.start();
    client = createORPCClient(new RPCLink({ port: channel.port1 }));
    const tasks = fakeTaskCreationOf(app);
    tasks.git.addRepository({ root: ROOT, userName: "Ada Lovelace" });
    tasks.picker.answer(ROOT);
    repoId = (await client.repo.add())?.id ?? "";
    fakeFlowDiskOf(app).put(`${ROOT}/.verdikt/flows`, [
      { name: "triage", text: TRIAGE_TEXT },
    ]);
    fakeSkillDiskOf(app).put(`${ROOT}/.claude/skills`, [
      { folder: "research", text: "" },
    ]);
    await fakeMcpOf(app).disk.write(
      { root: ROOT, path: ".verdikt/mcp.yaml" },
      MCP_FILE,
    );
  });

  afterEach(async () => {
    channel.port1.close();
    await app.close();
  });

  it("opens the sign-in page of a server a step uses, and lists it signed in once the page answers", async () => {
    const launch = { repoId, prompt: "/triage the login", ...CHOICES };
    await expect(client.flow.prepare(launch)).resolves.toMatchObject({
      signIns: [
        {
          server: "linear",
          url: "https://mcp.linear.app/mcp",
          signedIn: false,
        },
      ],
    });

    const opened = await client.mcpServer.signIn({
      ...launch,
      server: "linear",
    });
    expect(opened).toMatchObject({ state: "opened" });
    const settled = client.mcpServer.signInSettled({
      ...launch,
      server: "linear",
    });
    const { redirects } = fakeMcpOf(app);
    await vi.waitFor(() => {
      expect(redirects.states()).toHaveLength(1);
    });
    redirects.answer(redirects.states()[0] ?? "", {
      code: "code-1",
      issuer: null,
    });

    await expect(settled).resolves.toEqual({ signedIn: true });
    const check = await client.flow.prepare(launch);
    expect(check.signIns).toEqual([
      { server: "linear", url: "https://mcp.linear.app/mcp", signedIn: true },
    ]);
    expect(JSON.stringify(check)).not.toContain("token-code-1");
  });

  it("refuses to sign in to a server no step of the flow uses", async () => {
    const launch = { repoId, prompt: "/triage the login", ...CHOICES };
    await expect(
      client.mcpServer.signIn({ ...launch, server: "sentry" }),
    ).rejects.toThrow("GENERIC.ARGUMENT_INVALID");
  });
});
