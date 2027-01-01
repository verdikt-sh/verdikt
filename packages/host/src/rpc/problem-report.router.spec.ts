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
import { ClaudeCodeService } from "@repo/core/modules/claude-code/claude-code.service";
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
import type { HostContract, Report } from "@repo/sdk";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const DRAFT: Report = {
  title: "It broke",
  type: "Bug",
  writer: null,
  sections: [{ kind: "words", text: "It broke" }],
};

describe("the writing of a report over the host router", () => {
  let app: INestApplicationContext;
  let channel: MessageChannel;
  let client: ContractRouterClient<HostContract>;

  beforeEach(async () => {
    app = await NestFactory.createApplicationContext(
      HostModule.forRoot({
        env: { VERDIKT_APP_VERSION: "9.9.9", VERDIKT_HOST_ADAPTERS: "fake" },
        run: null,
        cipher: {
          encrypt: () => Promise.resolve(null),
          decrypt: () => Promise.resolve(null),
        },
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
      team: app.get(TeamService),
      insights: app.get(InsightsService),
      deviceStorage: app.get(DeviceStorageService),
      labels: app.get(LabelService),
      costs: app.get(CostService),
      flows: app.get(FlowService),
      tools: app.get(ToolService),
      problemReports: app.get(ProblemReportService),
      agentAccounts: app.get(AgentAccountService),
      automations: app.get(AutomationService),
    });
    channel.port1.start();
    client = createORPCClient(new RPCLink({ port: channel.port1 }));
  });

  afterEach(async () => {
    channel.port1.close();
    await app.close();
  });

  it("streams what claude wrote, once", async () => {
    vi.spyOn(app.get(ClaudeCodeService), "print").mockResolvedValue(
      JSON.stringify({
        title: "Saving fails",
        type: "Bug",
        steps: "1. Save",
        expected: "",
        lead: "",
        queries: ["a", "b", "c"],
      }),
    );

    const told: unknown[] = [];
    for await (const writing of await client.problemReport.watchWriting({
      draft: DRAFT,
    })) {
      told.push(writing);
    }

    expect(told).toEqual([
      {
        kind: "written",
        draft: {
          title: "Saving fails",
          type: "Bug",
          writer: "Claude",
          sections: [
            expect.objectContaining({ kind: "words", text: "It broke" }),
            expect.objectContaining({ kind: "writing", text: "1. Save" }),
          ],
          marker: "<!-- verdikt:from-app -->",
        },
        duplicates: [],
        searched: true,
        hidden: [],
      },
    ]);
  });

  it("stops claude as soon as the page leaves", async () => {
    const print = vi
      .spyOn(app.get(ClaudeCodeService), "print")
      .mockReturnValue(new Promise(() => undefined));
    const controller = new AbortController();
    await client.problemReport.watchWriting(
      { draft: DRAFT },
      { signal: controller.signal },
    );
    await vi.waitFor(() => {
      expect(print).toHaveBeenCalledOnce();
    });

    controller.abort();

    await vi.waitFor(() => {
      expect(print.mock.calls[0]?.[0].signal?.aborted).toBe(true);
    });
  });
});
