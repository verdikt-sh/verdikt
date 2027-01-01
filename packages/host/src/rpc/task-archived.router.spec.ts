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
import { archiveTask } from "@repo/core/test-utils/archive-testing";
import { fakeTaskCreationOf } from "@repo/core/test-utils/task-creation-testing";
import { CommandQuestionFeed } from "@repo/host/command/command-question-feed";
import { CommandWrites } from "@repo/host/command/command-writes";
import { HostModule } from "@repo/host/host.module";
import { hostRouter } from "@repo/host/rpc/host.router";
import { HostRpcServer } from "@repo/host/rpc/rpc.server";
import type { HostContract } from "@repo/sdk";
import { afterEach, describe, expect, it } from "vitest";

const TASK = "0190a3c2-7b1e-7c00-8000-000000000001";
const OTHER_TASK = "0190a3c2-7b1e-7c00-8000-000000000002";
const ROOT = "/code/platform";
const ARCHIVED_AT = new Date("2026-11-14T10:00:00.000Z");
const SILENT_KEYCHAIN = {
  encrypt: () => Promise.resolve(null),
  decrypt: () => Promise.resolve(null),
};

describe("the archives over the host router", () => {
  let app: INestApplicationContext;
  let channel: MessageChannel;
  let client: ContractRouterClient<HostContract>;

  async function start(env: Record<string, string>): Promise<void> {
    app = await NestFactory.createApplicationContext(
      HostModule.forRoot({
        env: {
          VERDIKT_APP_VERSION: "9.9.9",
          VERDIKT_HOST_ADAPTERS: "fake",
          ...env,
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

  it("answers no archive while the stored tasks are all live", async () => {
    await start({});
    await createTask(TASK, "Fix the login");

    await expect(client.task.archived()).resolves.toEqual({
      tasks: [],
      flowConversations: [],
      toolConversations: [],
      sessions: [],
    });
  });

  it("answers an archived task with its date in ISO, and leaves it out of the live list", async () => {
    await start({});
    await createTask(TASK, "Fix the login");
    await createTask(OTHER_TASK, "Export the rate card");

    await archiveTask(app, { taskId: OTHER_TASK, at: ARCHIVED_AT });

    await expect(client.task.archived()).resolves.toEqual({
      tasks: [
        {
          id: OTHER_TASK,
          title: "Export the rate card",
          repoName: "platform",
          sessionCount: 1,
          documentCount: null,
          onCheckout: false,
          archivedAt: "2026-11-14T10:00:00.000Z",
          flowName: null,
        },
      ],
      flowConversations: [],
      toolConversations: [],
      sessions: [],
    });
    const { tasks } = await client.task.list();
    expect(tasks.map((task) => task.id)).toEqual([TASK]);
  });

  it("answers one archived task to read, its documents and the conversation of its session", async () => {
    await start({});
    await createTask(TASK, "Fix the login");
    await expect(client.archive.task({ taskId: TASK })).resolves.toBeNull();

    await archiveTask(app, { taskId: TASK, at: ARCHIVED_AT });

    const view = await client.archive.task({ taskId: TASK });
    expect(view).toMatchObject({
      id: TASK,
      title: "Fix the login",
      repoName: "platform",
      orgId: null,
      archivedAt: "2026-11-14T10:00:00.000Z",
      flowConversation: null,
    });
    const [session] = view?.sessions ?? [];
    expect(session).toMatchObject({ agent: "claude", hasConversation: false });
    await expect(
      client.archive.conversation({ sessionId: session?.id ?? "" }),
    ).resolves.toBeNull();
    const { documents } = await client.archive.documents({ taskId: TASK });
    const [prompt] = documents;
    expect(prompt).toMatchObject({ kind: "markdown", initialPrompt: true });
    await expect(
      client.archive.readDocument({ taskId: TASK, path: prompt?.path ?? "" }),
    ).resolves.toMatchObject({
      kind: "read",
      file: { kind: "markdown", content: "Fix the login" },
    });
    await expect(
      client.archive.readDocument({ taskId: TASK, path: "nowhere.md" }),
    ).resolves.toEqual({ kind: "missing", file: null });
  });
});
