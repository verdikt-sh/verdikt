import { MessageChannel } from "node:worker_threads";

import type { INestApplicationContext } from "@nestjs/common";
import { NestFactory } from "@nestjs/core";
import { CommandBus, QueryBus } from "@nestjs/cqrs";
import { createORPCClient } from "@orpc/client";
import { RPCLink } from "@orpc/client/message-port";
import type { ContractRouterClient } from "@orpc/contract";
import { EXCEPTION_CODES as CORE_EXCEPTION_CODES } from "@repo/core/libs/exceptions/exception.codes";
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
import { fakeTaskCreationOf } from "@repo/core/test-utils/task-creation-testing";
import { CommandQuestionFeed } from "@repo/host/command/command-question-feed";
import { CommandWrites } from "@repo/host/command/command-writes";
import { HostModule } from "@repo/host/host.module";
import { hostRouter } from "@repo/host/rpc/host.router";
import { HostRpcServer } from "@repo/host/rpc/rpc.server";
import type { HostContract } from "@repo/sdk";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

const TASK = "0190a3c2-7b1e-7c00-8000-000000000001";
const SESSION = "0190a3c2-7b1e-7c00-9000-000000000001";
const OTHER_SESSION = "0190a3c2-7b1e-7c00-9000-000000000002";
const UNKNOWN_SESSION = "0190a3c2-7b1e-7c00-9000-0000000000ff";
const ROOT = "/code/platform";
const CHOICES = {
  model: "opus",
  effort: "high",
  permissionMode: "own",
  fastMode: false,
} as const;
const SILENT_KEYCHAIN = {
  encrypt: () => Promise.resolve(null),
  decrypt: () => Promise.resolve(null),
};

describe("restoring a session over the host router", () => {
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
    channel.port1.start();
    client = createORPCClient(new RPCLink({ port: channel.port1 }));
    const tasks = fakeTaskCreationOf(app);
    tasks.git.addRepository({ root: ROOT, userName: "Ada Lovelace" });
    tasks.picker.answer(ROOT);
    const repo = await client.repo.add();
    await client.task.create({
      orgId: null,
      id: TASK,
      prompt: "Fix the login",
      repoId: repo?.id ?? "",
      session: { id: SESSION, ...CHOICES },
    });
    await client.session.create({
      id: OTHER_SESSION,
      taskId: TASK,
      prompt: "Write the tests",
      ...CHOICES,
    });
    await client.session.archive({ sessionId: SESSION });
  });

  afterEach(async () => {
    channel.port1.close();
    await app.close();
  });

  it("puts the session back under its task, off, and out of the archives", async () => {
    await expect(
      client.session.restore({ taskId: TASK, sessionId: SESSION }),
    ).resolves.toMatchObject({
      id: SESSION,
      title: "Fix the login",
      state: "off",
      conversationMissing: false,
    });

    const { tasks } = await client.task.list();
    expect(
      tasks.map((task) => ({
        id: task.id,
        sessions: task.sessions.map(({ id, state }) => ({ id, state })),
      })),
    ).toEqual([
      {
        id: TASK,
        sessions: [
          { id: OTHER_SESSION, state: "on" },
          { id: SESSION, state: "off" },
        ],
      },
    ]);
    await expect(client.task.archived()).resolves.toEqual({
      tasks: [],
      flowConversations: [],
      toolConversations: [],
      sessions: [],
    });
  });

  it("refuses a session whose task is archived, and leaves the task in the archives", async () => {
    await client.task.archive({ taskId: TASK });

    await expect(
      client.session.restore({ taskId: TASK, sessionId: SESSION }),
    ).rejects.toMatchObject({
      code: CORE_EXCEPTION_CODES.SESSION_TASK_ARCHIVED,
    });
    const archived = await client.task.archived();
    expect(archived.tasks.map(({ id }) => id)).toEqual([TASK]);
    await expect(client.task.list()).resolves.toEqual({
      tasks: [],
      flowConversations: [],
      toolConversations: [],
    });
  });

  it("refuses an unknown session", async () => {
    await expect(
      client.session.restore({ taskId: TASK, sessionId: UNKNOWN_SESSION }),
    ).rejects.toMatchObject({ code: CORE_EXCEPTION_CODES.ARGUMENT_INVALID });
  });
});
