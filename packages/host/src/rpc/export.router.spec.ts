import { MessageChannel } from "node:worker_threads";

import type { INestApplicationContext } from "@nestjs/common";
import { NestFactory } from "@nestjs/core";
import { CommandBus, QueryBus } from "@nestjs/cqrs";
import { createORPCClient, ORPCError, safe } from "@orpc/client";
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
import { fakeOpenInOf } from "@repo/core/test-utils/open-in-testing";
import { CommandQuestionFeed } from "@repo/host/command/command-question-feed";
import { CommandWrites } from "@repo/host/command/command-writes";
import { HostModule } from "@repo/host/host.module";
import { hostRouter } from "@repo/host/rpc/host.router";
import { HostRpcServer } from "@repo/host/rpc/rpc.server";
import { type HostContract, revealExportInputSchema } from "@repo/sdk";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

const SILENT_KEYCHAIN = {
  encrypt: () => Promise.resolve(null),
  decrypt: () => Promise.resolve(null),
};

let app: INestApplicationContext;
let channel: MessageChannel;
let client: ContractRouterClient<HostContract>;

function asError(value: unknown): ORPCError<string, unknown> {
  if (!(value instanceof ORPCError)) {
    throw new TypeError("expected an ORPCError");
  }
  return value;
}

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

describe("the solo export", () => {
  it("writes an export, then shows it selected in Finder", async () => {
    const exported = await client.export.run();

    expect(
      revealExportInputSchema.safeParse({ name: exported.name }).success,
    ).toBe(true);
    expect(exported.shownPath).toBe(`~/Downloads/${exported.name}`);
    await expect(
      client.export.reveal({ name: exported.name }),
    ).resolves.toBeNull();
    expect(fakeOpenInOf(app).launcher.plans.map(({ args }) => args)).toEqual([
      ["-R", `/fake/home/Downloads/${exported.name}`],
    ]);
  });

  it("says EXPORT.NOT_FOUND for an export no longer in Downloads", async () => {
    const [error] = await safe(
      client.export.reveal({ name: "verdikt-export-2026-11-13.zip" }),
    );

    expect(asError(error).code).toBe("EXPORT.NOT_FOUND");
  });

  it("refuses a name that is not an export's before it reaches the core", async () => {
    const [error] = await safe(
      client.export.reveal({ name: "../../.ssh/id_ed25519" }),
    );

    expect(asError(error).code).toBe("BAD_REQUEST");
    expect(fakeOpenInOf(app).launcher.plans).toEqual([]);
  });

  it("builds only names reveal takes, copies of the day included", async () => {
    const names: string[] = [];
    for (let run = 0; run < 3; run += 1) {
      names.push((await client.export.run()).name);
    }

    expect(names[1]).toBe(names[0]?.replace(/\.zip$/u, "-2.zip"));
    expect(names[2]).toBe(names[0]?.replace(/\.zip$/u, "-3.zip"));
    for (const name of names) {
      expect(revealExportInputSchema.safeParse({ name }).success).toBe(true);
      await expect(client.export.reveal({ name })).resolves.toBeNull();
    }
  });
});
