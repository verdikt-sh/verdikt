import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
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
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { recordPerfFigure } from "../../../../scripts/test-env/perf-figures.mts";

const FAKE_CARDS = 5000;
const EMAIL = "alex@northwind.dev";

const SERVER = {
  answers: "ok",
  organisation: "Northwind",
  organisationId: "0193f5a0-7c1e-7a00-8000-000000000001",
  release: "0.1.0",
  protocol: 1,
  appFloor: { protocol: 1, release: "0.1.0" },
  accounts: [{ email: EMAIL, password: "correct-horse", role: "member" }],
  members: [
    {
      id: "0190a3c2-7b1e-7c00-8000-0000000000e2",
      name: "Grace",
      email: "grace@northwind.dev",
      role: "member",
      deviceCount: 1,
    },
  ],
};

let directory: string;
let app: INestApplicationContext;
let channel: MessageChannel;

beforeEach(async () => {
  directory = await mkdtemp(join(tmpdir(), "verdikt-host-team-perf-"));
});

afterEach(async () => {
  channel.port1.close();
  await app.close();
  await rm(directory, { recursive: true, force: true });
});

async function connectedClient(): Promise<ContractRouterClient<HostContract>> {
  const serverFile = join(directory, "test-server.json");
  await writeFile(serverFile, JSON.stringify(SERVER));
  app = await NestFactory.createApplicationContext(
    HostModule.forRoot({
      env: {
        VERDIKT_APP_VERSION: "0.1.0",
        VERDIKT_HOST_ADAPTERS: "fake",
        VERDIKT_FAKE_TEAM: String(FAKE_CARDS),
      },
      run: null,
      cipher: {
        encrypt: () => Promise.resolve(null),
        decrypt: () => Promise.resolve(null),
      },
      testServerFile: serverFile,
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
  channel.port1.start();
  const client: ContractRouterClient<HostContract> = createORPCClient(
    new RPCLink({ port: channel.port1 }),
  );
  await client.server.connect({
    server: "verdikt.northwind.dev",
    email: EMAIL,
    password: "correct-horse",
  });
  await vi.waitFor(async () => {
    expect(
      await app.get(ServerService).members(CONNECTED_ORGANISATION_ID),
    ).toHaveLength(1);
  });
  return client;
}

it(`serves ${FAKE_CARDS} fake cards, its time recorded`, async () => {
  const client = await connectedClient();

  const started = performance.now();
  const board = await client.team.board();
  const tookMs = performance.now() - started;

  recordPerfFigure({
    name: `Host: serve a board of ${String(FAKE_CARDS)} fake cards (one call)`,
    value: tookMs,
  });
  expect(tookMs).toBeGreaterThan(0);
  expect(tookMs).toBeLessThan(Number.POSITIVE_INFINITY);
  expect(board.cards).toHaveLength(FAKE_CARDS);
});
