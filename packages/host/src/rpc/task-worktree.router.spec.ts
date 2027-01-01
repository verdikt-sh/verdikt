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
import { WorktreeService } from "@repo/core/modules/worktree/worktree.service";
import { fakeTaskCreationOf } from "@repo/core/test-utils/task-creation-testing";
import { CommandQuestionFeed } from "@repo/host/command/command-question-feed";
import { CommandWrites } from "@repo/host/command/command-writes";
import { HostModule } from "@repo/host/host.module";
import { hostRouter } from "@repo/host/rpc/host.router";
import { HostRpcServer } from "@repo/host/rpc/rpc.server";
import type { HostContract } from "@repo/sdk";
import { afterEach, describe, expect, it, vi } from "vitest";

const TASK = "0190a3c2-7b1e-7c00-8000-000000000001";
const SESSION = "0190a3c2-7b1e-7c00-9000-000000000001";
const ROOT = "/code/platform";
const FAKE_HOME = "/fake/home";
const SILENT_KEYCHAIN = {
  encrypt: () => Promise.resolve(null),
  decrypt: () => Promise.resolve(null),
};

describe("a missing worktree over the host router", () => {
  let app: INestApplicationContext;
  let channel: MessageChannel;
  let client: ContractRouterClient<HostContract>;

  async function start(): Promise<void> {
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
  }

  async function createTask() {
    fakeTaskCreationOf(app).picker.answer(ROOT);
    const repo = await client.repo.add();
    return client.task.create({
      orgId: null,
      id: TASK,
      prompt: "Fix the login",
      repoId: repo?.id ?? "",
      session: {
        id: SESSION,
        model: "opus",
        effort: "high",
        permissionMode: "own",
        fastMode: false,
      },
    });
  }

  async function readyTask(): Promise<string> {
    const { git } = fakeTaskCreationOf(app);
    git.addRepository({ root: ROOT, userName: "Ada Lovelace" });
    await createTask();
    let path = "";
    await vi.waitFor(async () => {
      const place = await app.get(WorktreeService).placeOf(TASK);
      expect(place).not.toBeNull();
      path = place?.path ?? "";
    });
    return path;
  }

  afterEach(async () => {
    channel.port1.close();
    await app.close();
  });

  it("reads the worktree present, then missing once its folder is gone, and brings it back", async () => {
    await start();
    const path = await readyTask();
    await expect(
      client.task.worktreePresence({ taskId: TASK }),
    ).resolves.toEqual({ kind: "present", shown: null, branch: null });
    const { git, disk } = fakeTaskCreationOf(app);
    disk.dropFolder(path);
    git.dropFolder(path);

    await expect(
      client.task.worktreePresence({ taskId: TASK }),
    ).resolves.toEqual({
      kind: "missing",
      shown: `~${path.slice(FAKE_HOME.length)}`,
      branch: { name: "ada/fix-the-login", state: "kept", base: "main" },
    });

    const restored = await client.task.restoreWorktree({
      taskId: TASK,
      branch: "kept",
    });

    expect(restored).toMatchObject({
      task: { id: TASK, state: "off" },
      sessionId: SESSION,
    });
    await expect(
      client.task.restoreSettled({ taskId: TASK }),
    ).resolves.toMatchObject({ outcome: "done", path });
    await expect(
      client.task.worktreePresence({ taskId: TASK }),
    ).resolves.toEqual({ kind: "present", shown: null, branch: null });
  });

  it("makes the worktree of a task whose first try failed", async () => {
    await start();
    const { git } = fakeTaskCreationOf(app);
    vi.spyOn(git, "addWorktree").mockResolvedValueOnce("timed-out");
    git.addRepository({ root: ROOT, userName: "Ada Lovelace" });
    await expect(createTask()).resolves.toMatchObject({
      worktree: { status: "failed", failure: "timed-out" },
    });

    await client.task.retryWorktree({ taskId: TASK });

    expect((await client.task.list()).tasks).toMatchObject([
      { id: TASK, worktree: { status: "ready", failure: null } },
    ]);
  });
});
