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
import {
  type Actor,
  AT_THE_TERMINAL,
  AT_THE_WINDOW,
} from "@repo/host/command/actor";
import { CommandQuestionFeed } from "@repo/host/command/command-question-feed";
import { CommandWrites } from "@repo/host/command/command-writes";
import { HostModule } from "@repo/host/host.module";
import { hostRouter } from "@repo/host/rpc/host.router";
import { toStartSessionCommand } from "@repo/host/rpc/mappers/session.mapper";
import { HostRpcServer } from "@repo/host/rpc/rpc.server";
import type { HostContract } from "@repo/sdk";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const TASK = "0190a3c2-7b1e-7c00-8000-000000000001";
const SESSION = "0190a3c2-7b1e-7c00-9000-000000000001";
const OTHER_SESSION = "0190a3c2-7b1e-7c00-9000-000000000002";
const ROOT = "/code/platform";
const SILENT_KEYCHAIN = {
  encrypt: () => Promise.resolve(null),
  decrypt: () => Promise.resolve(null),
};

function keptFor(actor: Actor): boolean {
  return toStartSessionCommand(
    { sessionId: SESSION },
    { ...actor, writesWith: null },
  ).props.kept;
}

describe("the status of sessions over the host router", () => {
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
      session: {
        id: SESSION,
        model: "opus",
        effort: "high",
        permissionMode: "own",
        fastMode: false,
      },
    });
  });

  afterEach(async () => {
    channel.port1.close();
    await app.close();
  });

  it("streams an empty first batch at once, then the status a crash leaves", async () => {
    const controller = new AbortController();
    const stream = await client.session.watchStatuses(undefined, {
      signal: controller.signal,
    });
    const batches = stream[Symbol.asyncIterator]();

    await expect(batches.next()).resolves.toEqual({
      done: false,
      value: { changes: [] },
    });
    await app
      .get(SessionService)
      .ended(SESSION, { code: 1, signal: null, error: null });

    await expect(batches.next()).resolves.toEqual({
      done: false,
      value: {
        changes: [
          {
            sessionId: SESSION,
            status: "failed",
            markedUnread: false,
            silent: false,
          },
        ],
      },
    });
    controller.abort();
  });

  it("ends the host's stream as soon as the page leaves it", async () => {
    const watch = vi.spyOn(app.get(SessionService), "watchStatuses");
    const controller = new AbortController();
    const stream = await client.session.watchStatuses(undefined, {
      signal: controller.signal,
    });
    await stream[Symbol.asyncIterator]().next();
    const hosted = watch.mock.results[0]?.value as AsyncGenerator;

    controller.abort();

    await vi.waitFor(() => {
      expect(watch.mock.calls[0]?.[0].signal?.aborted).toBe(true);
    });
    await expect(hosted.next()).resolves.toEqual({
      done: true,
      value: undefined,
    });
  });

  it("streams the short title a new session takes, and nothing for the sessions made before", async () => {
    const controller = new AbortController();
    const stream = await client.session.watchTitles(undefined, {
      signal: controller.signal,
    });
    const titles = stream[Symbol.asyncIterator]();
    vi.spyOn(app.get(ClaudeCodeService), "print").mockResolvedValue(
      "Login fix",
    );

    await client.session.create({
      id: OTHER_SESSION,
      taskId: TASK,
      prompt: "Fix the login, which fails on Safari",
      model: "opus",
      effort: "high",
      permissionMode: "own",
      fastMode: false,
    });

    await expect(titles.next()).resolves.toEqual({
      done: false,
      value: { sessionId: OTHER_SESSION, title: "Login fix" },
    });
    controller.abort();
  });

  it("ends the host's stream of titles as soon as the page leaves it", async () => {
    const watch = vi.spyOn(app.get(SessionService), "watchTitles");
    const controller = new AbortController();
    await client.session.watchTitles(undefined, {
      signal: controller.signal,
    });
    await vi.waitFor(() => {
      expect(watch).toHaveBeenCalledOnce();
    });
    const hosted = watch.mock.results[0]?.value as AsyncGenerator;

    controller.abort();

    await vi.waitFor(() => {
      expect(watch.mock.calls[0]?.[0].signal?.aborted).toBe(true);
    });
    await expect(hosted.next()).resolves.toEqual({
      done: true,
      value: undefined,
    });
  });

  it("renames a session with its title trimmed, and refuses a blank title or a session it does not have", async () => {
    await expect(
      client.session.rename({ sessionId: SESSION, title: "  Login crash  " }),
    ).resolves.toBe(null);
    await expect(
      client.session.rename({ sessionId: SESSION, title: "   " }),
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });
    await expect(
      client.session.rename({ sessionId: OTHER_SESSION, title: "Elsewhere" }),
    ).rejects.toMatchObject({ code: "GENERIC.ARGUMENT_INVALID" });

    const { tasks } = await client.task.list();
    expect(tasks[0]?.sessions.map((session) => session.title)).toEqual([
      "Login crash",
    ]);
  });

  it("is told which session the page shows, and that it shows none", async () => {
    await expect(client.session.view({ sessionId: SESSION })).resolves.toBe(
      null,
    );
    await expect(client.session.view({ sessionId: null })).resolves.toBe(null);
  });

  it("keeps the unread mark of a session the page shows, and clears it once the user opens the session", async () => {
    await client.session.markUnread({ sessionId: SESSION });

    await client.session.view({ sessionId: SESSION });

    expect((await client.task.list()).tasks[0]?.sessions).toEqual([
      expect.objectContaining({ markedUnread: true }),
    ]);

    await client.session.view({ sessionId: SESSION, opened: true });

    expect((await client.task.list()).tasks[0]?.sessions).toEqual([
      expect.objectContaining({ markedUnread: false }),
    ]);
  });

  it("marks a session unread beside its status, even when it is off, and refuses a session it does not have", async () => {
    await client.session.turn({ sessionId: SESSION, state: "off" });
    await expect(
      client.session.markUnread({ sessionId: SESSION }),
    ).resolves.toBe(null);
    await expect(
      client.session.markUnread({ sessionId: OTHER_SESSION }),
    ).rejects.toMatchObject({ code: "GENERIC.ARGUMENT_INVALID" });

    const { tasks } = await client.task.list();
    expect(tasks[0]?.sessions).toEqual([
      expect.objectContaining({
        state: "off",
        status: "idle",
        markedUnread: true,
      }),
    ]);
  });

  it("refuses a session id that is not a UUID", async () => {
    await expect(
      client.session.view({ sessionId: "s1" }),
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });
    await expect(
      client.session.markUnread({ sessionId: "s1" }),
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });
  });

  it("answers the agent instruction the session's claude starts with", async () => {
    const { args } = await app.get(SessionService).startOf(SESSION);

    const instruction = await client.session.agentInstruction();

    expect(instruction).toEqual({
      text: args[args.indexOf("--append-system-prompt") + 1],
      lines: expect.any(Number),
    });
    expect(instruction.text).toMatch(/^You are running inside Verdikt/u);
  });

  it("answers the last screen kept of a session, and nothing for one never kept", async () => {
    await app.get(SessionService).keepScreen(SESSION, "Done.\r\n$ ");

    await expect(
      client.session.lastScreen({ sessionId: SESSION }),
    ).resolves.toEqual({ screen: "Done.\r\n$ " });
    await expect(
      client.session.lastScreen({ sessionId: OTHER_SESSION }),
    ).resolves.toBeNull();
  });

  it("ends with the window the start the page asks for, and keeps past it the one a command asks for", () => {
    expect(keptFor(AT_THE_WINDOW)).toBe(false);
    expect(keptFor(AT_THE_TERMINAL)).toBe(true);
    expect(
      keptFor({ kind: "step", runId: "0190a3c2", seq: 0, taskId: TASK }),
    ).toBe(true);
  });
});
