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

function shownOf(path: string): string {
  expect(path.startsWith(`${FAKE_HOME}/`)).toBe(true);
  return `~${path.slice(FAKE_HOME.length)}`;
}
const SILENT_KEYCHAIN = {
  encrypt: () => Promise.resolve(null),
  decrypt: () => Promise.resolve(null),
};

describe("the restores over the host router", () => {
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

  async function archivedTask(): Promise<string> {
    const { git, picker, disk } = fakeTaskCreationOf(app);
    git.addRepository({ root: ROOT, userName: "Ada Lovelace" });
    picker.answer(ROOT);
    const removeWorktree = git.removeWorktree.bind(git);
    vi.spyOn(git, "removeWorktree").mockImplementation(async (input) => {
      const removal = await removeWorktree(input);
      disk.dropFolder(input.path);
      return removal;
    });
    const repo = await client.repo.add();
    await client.task.create({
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
    let path = "";
    await vi.waitFor(async () => {
      const place = await app.get(WorktreeService).placeOf(TASK);
      expect(place).not.toBeNull();
      path = place?.path ?? "";
    });
    await client.task.archive({ taskId: TASK });
    await expect(client.task.archiveSettled({ taskId: TASK })).resolves.toEqual(
      { outcome: "done" },
    );
    return path;
  }

  afterEach(async () => {
    channel.port1.close();
    await app.close();
  });

  it("answers the restored task with its session, then is done at the worktree's path", async () => {
    await start();
    const path = await archivedTask();

    const restored = await client.task.restore({ taskId: TASK });

    expect(restored).toMatchObject({
      task: { id: TASK, title: "Fix the login", state: "off" },
      sessionId: SESSION,
    });
    await expect(client.task.restoreSettled({ taskId: TASK })).resolves.toEqual(
      {
        outcome: "done",
        path,
        shown: shownOf(path),
        step: null,
        conflict: null,
        lostDocuments: [],
      },
    );
    await expect(client.task.restoreRun({ taskId: TASK })).resolves.toEqual({
      run: null,
      next: expect.any(Number),
    });
    const { tasks } = await client.task.list();
    expect(tasks.map((task) => task.id)).toEqual([TASK]);
  });

  it("streams the failed run after the version the page has, and answers it failed", async () => {
    await start();
    const path = await archivedTask();
    vi.spyOn(app.get(WorktreeService), "recreate").mockResolvedValueOnce({
      kind: "branch-elsewhere",
      path: "/code/platform-other",
    });

    await client.task.restore({ taskId: TASK });

    await expect(client.task.restoreSettled({ taskId: TASK })).resolves.toEqual(
      {
        outcome: "failed",
        path: null,
        shown: null,
        step: "worktree",
        conflict: null,
        lostDocuments: [],
      },
    );
    const snapshot = await client.task.restoreRun({ taskId: TASK });
    expect(snapshot.run).toEqual({
      kind: "task",
      step: "worktree",
      failure: { cause: "branch-elsewhere", detail: "/code/platform-other" },
      sessionId: SESSION,
      worktree: {
        path,
        shown: shownOf(path),
        branch: "ada/fix-the-login",
        base: null,
      },
      documents: { count: null, folder: ".verdikt/tasks/fix-the-login" },
      port: null,
    });
    const changes = await client.task.watchRestore({
      taskId: TASK,
      after: 0,
    });
    const first = await changes.next();
    expect(first).toEqual({ done: false, value: snapshot });
    await changes.return(undefined);
  });

  it("answers none when no restore runs", async () => {
    await start();

    await expect(client.task.restoreSettled({ taskId: TASK })).resolves.toEqual(
      {
        outcome: "none",
        path: null,
        shown: null,
        step: null,
        conflict: null,
        lostDocuments: [],
      },
    );
    await expect(client.task.restoreRun({ taskId: TASK })).resolves.toEqual({
      run: null,
      next: 0,
    });
  });
});
