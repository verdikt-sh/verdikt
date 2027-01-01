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
import type { TaskPanel } from "@repo/sdk/task-panel";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

const SILENT_KEYCHAIN = {
  encrypt: () => Promise.resolve(null),
  decrypt: () => Promise.resolve(null),
};

const TASK = "0190a3c2-7b1e-7c00-8000-000000000001";

function panel(paths: readonly string[], savedAt: number): TaskPanel {
  return {
    taskId: TASK,
    tabs: paths.map((path) => ({
      path,
      view: path.endsWith(".md") ? "source" : null,
      at: null,
      lines: null,
      scroll: null,
      thread: null,
    })),
    active: paths.at(-1) ?? null,
    full: false,
    dw: 640,
    search: null,
    viewPosition: 480,
    lastSessionId: null,
    savedAt,
  };
}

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
});

describe("the task panels", () => {
  it("lists no panel before any task kept one", async () => {
    await expect(client.taskPanel.list()).resolves.toEqual({ panels: [] });
  });

  it("lists the panel a task kept, as it was kept", async () => {
    await expect(
      client.taskPanel.keep(panel(["plan.md", "report.html"], 20)),
    ).resolves.toBeNull();

    await expect(client.taskPanel.list()).resolves.toEqual({
      panels: [panel(["plan.md", "report.html"], 20)],
    });
  });

  it("lists the task view at the top for a copy sent without its position", async () => {
    const { viewPosition: _dropped, ...older } = panel(["plan.md"], 20);

    await client.taskPanel.keep(older);

    await expect(client.taskPanel.list()).resolves.toEqual({
      panels: [{ ...panel(["plan.md"], 20), viewPosition: null }],
    });
  });

  it("keeps the newer panel when an older copy arrives after it", async () => {
    await client.taskPanel.keep(panel(["plan.md", "report.html"], 20));
    await client.taskPanel.keep(panel(["plan.md"], 10));

    await expect(client.taskPanel.list()).resolves.toEqual({
      panels: [panel(["plan.md", "report.html"], 20)],
    });
  });
});
