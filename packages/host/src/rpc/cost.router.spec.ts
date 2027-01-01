import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { MessageChannel } from "node:worker_threads";

import type { INestApplicationContext } from "@nestjs/common";
import { NestFactory } from "@nestjs/core";
import { CommandBus, EventBus, QueryBus } from "@nestjs/cqrs";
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
import { SessionReplyEndedEvent } from "@repo/core/modules/session/domain/session/session-reply-ended.event";
import { SessionService } from "@repo/core/modules/session/session.service";
import { SyncService } from "@repo/core/modules/sync/sync.service";
import { SystemService } from "@repo/core/modules/system/system.service";
import { TaskService } from "@repo/core/modules/task/task.service";
import { TeamService } from "@repo/core/modules/team/team.service";
import { ToolService } from "@repo/core/modules/tool/tool.service";
import { WorktreeService } from "@repo/core/modules/worktree/worktree.service";
import {
  claudeReplied,
  replyTokens,
  startCostSession,
} from "@repo/core/test-utils/cost-testing";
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
const PLAYED = "0190a3c2-7b1e-7c00-9000-000000000002";
const CONVERSATION_FILE = "/fake/home/.claude/projects/platform/one.jsonl";
const TOKENS_PER_USD = 250_000;
const ROOT = "/code/platform";
const SILENT_KEYCHAIN = {
  encrypt: () => Promise.resolve(null),
  decrypt: () => Promise.resolve(null),
};
const SERVER = {
  answers: "ok",
  organisation: "Northwind",
  release: "0.1.0",
  protocol: 1,
  appFloor: { protocol: 1, release: "0.1.0" },
  accounts: [
    { email: "alex@northwind.dev", password: "correct-horse", role: "member" },
  ],
};

describe("what the work costs over the host router", () => {
  let directory: string;
  let app: INestApplicationContext;
  let channel: MessageChannel;
  let client: ContractRouterClient<HostContract>;

  beforeEach(async () => {
    directory = await mkdtemp(join(tmpdir(), "verdikt-host-cost-"));
    const serverFile = join(directory, "server.json");
    await writeFile(serverFile, JSON.stringify(SERVER));
    app = await NestFactory.createApplicationContext(
      HostModule.forRoot({
        env: { VERDIKT_APP_VERSION: "0.1.0", VERDIKT_HOST_ADAPTERS: "fake" },
        run: null,
        cipher: SILENT_KEYCHAIN,
        testServerFile: serverFile,
      }),
      { logger: false },
    );
    app.get(SystemService).markReady();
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
      automations: app.get(AutomationService),
      insights: app.get(InsightsService),
      deviceStorage: app.get(DeviceStorageService),
      labels: app.get(LabelService),
      agentAccounts: app.get(AgentAccountService),
      costs: app.get(CostService),
      team: app.get(TeamService),
      flows: app.get(FlowService),
      tools: app.get(ToolService),
      problemReports: app.get(ProblemReportService),
    });
    channel.port1.start();
    client = createORPCClient(new RPCLink({ port: channel.port1 }));
    await client.server.connect({
      server: "verdikt.northwind.dev",
      email: "alex@northwind.dev",
      password: "correct-horse",
    });
  });

  afterEach(async () => {
    channel.port1.close();
    await app.close();
    await rm(directory, { recursive: true, force: true });
  });

  async function personalTask(): Promise<void> {
    const { git, picker } = fakeTaskCreationOf(app);
    git.addRepository({ root: ROOT, userName: "Ada Lovelace" });
    picker.answer(ROOT);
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
    await vi.waitFor(async () => {
      expect(await app.get(WorktreeService).placeOf(TASK)).not.toBeNull();
    });
  }

  function replyCosts(id: string, usd: number): void {
    const { tokens } = replyTokens();
    claudeReplied(app, {
      file: CONVERSATION_FILE,
      reply: replyTokens({
        id: `claude:${id}`,
        at: new Date(),
        tokens: { ...tokens, input: usd * TOKENS_PER_USD, output: 0 },
      }),
    });
    app
      .get(EventBus)
      .publish(
        new SessionReplyEndedEvent(
          TASK,
          PLAYED,
          PLAYED,
          CONVERSATION_FILE,
          null,
          null,
        ),
      );
  }

  it("tells what a task cost, and tells who watches when a reply changes it", async () => {
    await personalTask();
    const stop = new AbortController();
    const changes = await client.cost.watchChanges(undefined, {
      signal: stop.signal,
    });
    const before = await changes.next();
    await expect(client.cost.ofTask({ taskId: TASK })).resolves.toEqual({
      total: { usd: 0, notKnown: [] },
      runs: [],
      steps: [],
      sessions: [],
    });

    await startCostSession(app, {
      id: PLAYED,
      taskId: TASK,
      conversationId: PLAYED,
      conversationFile: CONVERSATION_FILE,
      startedAt: new Date(),
    });
    replyCosts("one", 2);
    const after = await changes.next();
    if (before.done || after.done) {
      throw new Error("the cost feed ended");
    }
    expect(after.value.revision).toBeGreaterThan(before.value.revision);

    const amount = { usd: 2, notKnown: [] };
    await vi.waitFor(async () => {
      await expect(client.cost.ofTask({ taskId: TASK })).resolves.toEqual({
        total: amount,
        runs: [],
        steps: [],
        sessions: [{ sessionId: PLAYED, amount }],
      });
    });
    stop.abort();
  });

  it("reports the costs of a period and the values to filter them by", async () => {
    await personalTask();
    await startCostSession(app, {
      id: PLAYED,
      taskId: TASK,
      conversationId: PLAYED,
      conversationFile: CONVERSATION_FILE,
      startedAt: new Date(),
    });
    replyCosts("one", 2);
    const scope = {
      space: { kind: "mine" as const },
      timeZone: "Europe/Paris",
      range: { from: null, to: "2099-01-01T00:00:00.000Z" },
    };
    const ask = { previous: null, by: "task", thenBy: "model" } as const;

    await vi.waitFor(async () => {
      const { total } = await client.cost.report({
        ...scope,
        ...ask,
        filters: [],
      });
      expect(total.usd).toBe(2);
    });
    await expect(
      client.cost.report({
        ...scope,
        ...ask,
        filters: [{ by: "model", in: ["claude-opus-5-6"] }],
      }),
    ).resolves.toMatchObject({
      scope: "me",
      rows: [
        {
          key: TASK,
          only: { by: "task", in: [TASK] },
          amount: { usd: 2, notKnown: [] },
          top: { name: "Opus 5.6", usd: 2 },
          target: { taskId: TASK, opens: "own" },
        },
      ],
    });
    const { dimensions } = await client.cost.choices(scope);
    expect(dimensions).toContainEqual({
      by: "agent",
      values: [{ key: "claude", name: "Claude", detail: null }],
    });
  });

  it("keeps the labels and the costs of an archived task, whose row opens it as archived", async () => {
    await personalTask();
    await client.label.set({
      taskId: TASK,
      set: [{ key: "client", value: "acme" }],
      remove: [],
    });
    await startCostSession(app, {
      id: PLAYED,
      taskId: TASK,
      conversationId: PLAYED,
      conversationFile: CONVERSATION_FILE,
      startedAt: new Date(),
    });
    replyCosts("one", 2);
    await vi.waitFor(async () => {
      expect((await client.cost.ofTask({ taskId: TASK }))?.total.usd).toBe(2);
    });

    await app.get(TaskService).archive(TASK, { documents: 0 });

    const report = await client.cost.report({
      space: { kind: "mine" },
      timeZone: "UTC",
      range: { from: null, to: "2099-01-01T00:00:00.000Z" },
      previous: null,
      by: "task",
      thenBy: null,
      filters: [],
    });
    expect(report.rows).toMatchObject([
      { key: TASK, target: { taskId: TASK, opens: "archived" } },
    ]);
    await expect(client.cost.ofTask({ taskId: TASK })).resolves.toMatchObject({
      total: { usd: 2 },
    });
    const { tasks } = await client.label.tasks({ orgId: null });
    expect(tasks).toMatchObject([
      { taskId: TASK, labels: [{ key: "client", value: "acme" }] },
    ]);
  });

  it("tells no cost of a task that is not on this device", async () => {
    await expect(client.cost.ofTask({ taskId: TASK })).resolves.toBeNull();
  });
});
