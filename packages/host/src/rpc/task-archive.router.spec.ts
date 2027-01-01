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
import { afterEach, describe, expect, it, vi } from "vitest";

const TASK = "0190a3c2-7b1e-7c00-8000-000000000001";
const OTHER_TASK = "0190a3c2-7b1e-7c00-8000-000000000002";
const ROOT = "/code/platform";
const UNKNOWN_TASK = "0190a3c2-7b1e-7c00-8000-0000000000ff";
const SILENT_KEYCHAIN = {
  encrypt: () => Promise.resolve(null),
  decrypt: () => Promise.resolve(null),
};

describe("archiving a task over the host router", () => {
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

  async function readyWorktreeOf(id: string): Promise<string> {
    return vi.waitFor(async () => {
      const { tasks } = await client.task.list();
      const worktree = tasks.find((task) => task.id === id)?.worktree;
      if (worktree?.status !== "ready" || worktree.path === null) {
        throw new Error("the worktree is not ready yet");
      }
      return worktree.path;
    });
  }

  afterEach(async () => {
    channel.port1.close();
    await app.close();
  });

  it("archives a task, answers done once cleaned, and moves it from the live list to the archives", async () => {
    await start({});
    await createTask(TASK, "Fix the login");
    await createTask(OTHER_TASK, "Export the rate card");

    await client.task.archive({ taskId: OTHER_TASK });

    await expect(
      client.task.archiveSettled({ taskId: OTHER_TASK }),
    ).resolves.toEqual({ outcome: "done" });
    const { tasks } = await client.task.list();
    expect(tasks.map((task) => task.id)).toEqual([TASK]);
    const archived = await client.task.archived();
    expect(
      archived.tasks.map(({ id, documentCount }) => ({ id, documentCount })),
    ).toEqual([{ id: OTHER_TASK, documentCount: 1 }]);
  });

  it("answers done for a task that was never archived", async () => {
    await start({});
    await createTask(TASK, "Fix the login");

    await expect(client.task.archiveSettled({ taskId: TASK })).resolves.toEqual(
      { outcome: "done" },
    );
  });

  it("refuses an unknown task, and archives nothing", async () => {
    await start({});
    await createTask(TASK, "Fix the login");

    await expect(
      client.task.archive({ taskId: UNKNOWN_TASK }),
    ).rejects.toMatchObject({ code: CORE_EXCEPTION_CODES.ARGUMENT_INVALID });
    await expect(client.task.archived()).resolves.toEqual({
      tasks: [],
      flowConversations: [],
      toolConversations: [],
      sessions: [],
    });
  });

  it("lists the uncommitted files of a ready worktree, with their status and counts", async () => {
    await start({});
    await createTask(TASK, "Fix the login");
    const path = await readyWorktreeOf(TASK);
    const { git } = fakeTaskCreationOf(app);
    git.dirty(path, {
      path: "src/login.ts",
      status: "modified",
      added: 12,
      removed: 3,
    });
    git.dirty(path, {
      path: "notes.md",
      status: "untracked",
      added: null,
      removed: null,
    });

    await expect(client.task.uncommitted({ taskId: TASK })).resolves.toEqual({
      uncommitted: {
        kind: "listed",
        files: [
          { path: "src/login.ts", status: "modified", added: 12, removed: 3 },
          { path: "notes.md", status: "untracked", added: null, removed: null },
        ],
        total: 2,
      },
      teardown: false,
    });
  });

  it("lists the first two hundred files, and counts them all", async () => {
    await start({});
    await createTask(TASK, "Fix the login");
    const path = await readyWorktreeOf(TASK);
    const { git } = fakeTaskCreationOf(app);
    for (let index = 0; index < 205; index += 1) {
      git.dirty(path, {
        path: `file-${index}.ts`,
        status: "added",
        added: 1,
        removed: 0,
      });
    }

    const answer = await client.task.uncommitted({ taskId: TASK });

    expect(answer.uncommitted).toMatchObject({ kind: "listed", total: 205 });
    expect(
      answer.uncommitted.kind === "listed" && answer.uncommitted.files.length,
    ).toBe(200);
  });

  it("answers an empty list when everything is committed", async () => {
    await start({});
    await createTask(TASK, "Fix the login");
    await readyWorktreeOf(TASK);

    await expect(client.task.uncommitted({ taskId: TASK })).resolves.toEqual({
      uncommitted: { kind: "listed", files: [], total: 0 },
      teardown: false,
    });
  });

  it.each([
    ["git took too long", { kind: "timed-out" }],
    ["git could not read the worktree", { kind: "unreadable" }],
  ] as const)("answers unknown when %s", async (_cause, answer) => {
    await start({});
    await createTask(TASK, "Fix the login");
    await readyWorktreeOf(TASK);
    vi.spyOn(fakeTaskCreationOf(app).git, "uncommitted").mockResolvedValue(
      answer,
    );

    await expect(client.task.uncommitted({ taskId: TASK })).resolves.toEqual({
      uncommitted: { kind: "unknown" },
      teardown: false,
    });
  });

  it("answers none for a task without a worktree", async () => {
    await start({});

    await expect(
      client.task.uncommitted({ taskId: UNKNOWN_TASK }),
    ).resolves.toEqual({ uncommitted: { kind: "none" }, teardown: false });
  });
});
