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
import { ConversationDownloadService } from "@repo/core/modules/conversation-download/conversation-download.service";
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
import { archiveTask } from "@repo/core/test-utils/archive-testing";
import { fakeTaskCreationOf } from "@repo/core/test-utils/task-creation-testing";
import { CommandQuestionFeed } from "@repo/host/command/command-question-feed";
import { CommandWrites } from "@repo/host/command/command-writes";
import { HostModule } from "@repo/host/host.module";
import { hostRouter } from "@repo/host/rpc/host.router";
import { HostRpcServer } from "@repo/host/rpc/rpc.server";
import type { HostContract } from "@repo/sdk";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const TASK = "0190a3c2-7b1e-7c00-8000-000000000001";
const SESSION = "0190a3c2-7b1e-7c00-9000-000000000001";
const ROOT = "/code/platform";
const ARCHIVED_AT = new Date("2026-11-14T10:00:00.000Z");
const SILENT_KEYCHAIN = {
  encrypt: () => Promise.resolve(null),
  decrypt: () => Promise.resolve(null),
};

describe("the archived conversations over the host router", () => {
  let app: INestApplicationContext;
  let channel: MessageChannel;
  let client: ContractRouterClient<HostContract>;

  async function start(): Promise<void> {
    app = await NestFactory.createApplicationContext(
      HostModule.forRoot({
        env: {
          VERDIKT_APP_VERSION: "9.9.9",
          VERDIKT_HOST_ADAPTERS: "fake",
        },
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
      labels: app.get(LabelService),
      costs: app.get(CostService),
      automations: app.get(AutomationService),
      insights: app.get(InsightsService),
      deviceStorage: app.get(DeviceStorageService),
      team: app.get(TeamService),
      flows: app.get(FlowService),
      tools: app.get(ToolService),
      problemReports: app.get(ProblemReportService),
      agentAccounts: app.get(AgentAccountService),
    });
    channel.port1.start();
    client = createORPCClient(new RPCLink({ port: channel.port1 }));
  }

  async function createTask(id: string, prompt: string): Promise<void> {
    const tasks = fakeTaskCreationOf(app);
    tasks.git.addRepository({ root: ROOT, userName: "Ada Lovelace" });
    tasks.picker.answer(ROOT);
    const repo = await client.repo.add();
    await client.task.create({
      orgId: null,
      id,
      prompt,
      repoId: repo?.id ?? "",
      session: {
        id: `${id.slice(0, 19)}9${id.slice(20)}`,
        model: "opus",
        effort: "high",
        permissionMode: "own",
        fastMode: false,
      },
    });
  }

  afterEach(async () => {
    channel.port1.close();
    await app.close();
  });

  beforeEach(async () => {
    await start();
    await createTask(TASK, "Fix the login");
    await archiveTask(app, { taskId: TASK, at: ARCHIVED_AT });
  });

  it("answers what the server has of each conversation, and what a download came to", async () => {
    const downloads = app.get(ConversationDownloadService);
    vi.spyOn(downloads, "availabilityOf").mockResolvedValue(
      new Map([
        [SESSION, { kind: "available", bytes: 12, updatedAt: ARCHIVED_AT }],
      ]),
    );
    const download = vi
      .spyOn(downloads, "download")
      .mockResolvedValue("downloaded");

    await expect(
      client.archive.serverConversations({ taskId: TASK }),
    ).resolves.toEqual({
      orgId: null,
      conversations: [{ sessionId: SESSION, state: "available" }],
    });
    expect(download).not.toHaveBeenCalled();

    const asked = { taskId: TASK, sessionId: SESSION };
    await expect(client.archive.downloadConversation(asked)).resolves.toEqual({
      ended: "downloaded",
    });
    expect(download).toHaveBeenCalledExactlyOnceWith(asked);
  });

  it("answers that a Personal task has nothing on a server to download", async () => {
    await expect(
      client.archive.serverConversations({ taskId: TASK }),
    ).resolves.toEqual({ orgId: null, conversations: [] });
    await expect(
      client.archive.downloadConversation({ taskId: TASK, sessionId: SESSION }),
    ).resolves.toEqual({ ended: "not-kept" });
  });

  it("refuses an id that is not one", async () => {
    await expect(
      client.archive.serverConversations({ taskId: "nope" }),
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });
    await expect(
      client.archive.downloadConversation({ taskId: TASK, sessionId: "nope" }),
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });
  });

  it("answers which conversations are on this computer", async () => {
    await expect(client.archive.conversationsHere()).resolves.toEqual({
      sessions: [],
      conversationTasks: [],
    });
  });
});
