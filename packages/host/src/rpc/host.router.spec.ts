import { MessageChannel } from "node:worker_threads";

import type { INestApplicationContext } from "@nestjs/common";
import { NestFactory } from "@nestjs/core";
import { CommandBus, QueryBus } from "@nestjs/cqrs";
import {
  createORPCClient,
  isDefinedError,
  ORPCError,
  safe,
} from "@orpc/client";
import { RPCLink } from "@orpc/client/message-port";
import { oc, type ContractRouterClient } from "@orpc/contract";
import { implement } from "@orpc/server";
import { ArgumentInvalidException } from "@repo/core/libs/exceptions/exception";
import { ExceptionBase } from "@repo/core/libs/exceptions/exception.base";
import { EXCEPTION_CODES as CORE_EXCEPTION_CODES } from "@repo/core/libs/exceptions/exception.codes";
import { AgentAccountService } from "@repo/core/modules/agent-account/agent-account.service";
import { ArchiveService } from "@repo/core/modules/archive/archive.service";
import { AutomationService } from "@repo/core/modules/automation/automation.service";
import { CommandQuestionService } from "@repo/core/modules/command-question/command-question.service";
import { CostService } from "@repo/core/modules/cost/cost.service";
import { DocumentService } from "@repo/core/modules/document/document.service";
import { FlowService } from "@repo/core/modules/flow/flow.service";
import { InsightsService } from "@repo/core/modules/insights/insights.service";
import { LabelService } from "@repo/core/modules/label/label.service";
import { ProblemReportService } from "@repo/core/modules/problem-report/problem-report.service";
import {
  isAcknowledgement,
  PTY_INPUT_MAX_CHARS,
} from "@repo/core/modules/pty/pty.config";
import { ScriptService } from "@repo/core/modules/script/script.service";
import { SessionService } from "@repo/core/modules/session/session.service";
import { SyncService } from "@repo/core/modules/sync/sync.service";
import { SystemService } from "@repo/core/modules/system/system.service";
import { TeamService } from "@repo/core/modules/team/team.service";
import { TERMINAL_PROGRAMS } from "@repo/core/modules/terminal/terminal.config";
import { TerminalService } from "@repo/core/modules/terminal/terminal.service";
import { ToolService } from "@repo/core/modules/tool/tool.service";
import { fakeTaskCreationOf } from "@repo/core/test-utils/task-creation-testing";
import { CommandQuestionFeed } from "@repo/host/command/command-question-feed";
import { CommandWrites } from "@repo/host/command/command-writes";
import { HostModule } from "@repo/host/host.module";
import { type HostServices, hostRouter } from "@repo/host/rpc/host.router";
import { HostRpcServer } from "@repo/host/rpc/rpc.server";
import {
  type HostContract,
  type TaskList,
  terminalProgramSchema,
} from "@repo/sdk";
import {
  EXCEPTION_CODES,
  exceptionDataOf,
  isExceptionCode,
} from "@repo/sdk/exception-codes";
import {
  isAcknowledgement as isPageAcknowledgement,
  MAX_INPUT_CHARS,
  TERMINAL_PORT_FRAME,
} from "@repo/sdk/terminal-channel";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const SECRET = "SECRET_/Users/someone/.ssh/id_rsa";
const SILENT_KEYCHAIN = {
  encrypt: () => Promise.resolve(null),
  decrypt: () => Promise.resolve(null),
};
const CONNECT = {
  server: "verdikt.northwind.dev",
  email: "alex@northwind.dev",
  password: "correct-horse",
};
const TERMINAL_LIMIT = 64;
const ROOT = "/code/platform";
const TASK_IDS = [
  "0190a3c2-7b1e-7c00-8000-000000000001",
  "0190a3c2-7b1e-7c00-8000-000000000002",
  "0190a3c2-7b1e-7c00-8000-000000000003",
  "0190a3c2-7b1e-7c00-8000-000000000004",
] as const;

class HeldByAnotherMemberException extends ExceptionBase {
  public readonly code = CORE_EXCEPTION_CODES.SERVER_OTHER_MEMBER;

  public override readonly isMetadataPublic = true;
}

class OffCatalogueException extends ExceptionBase {
  public readonly code = "OFF.CATALOGUE";
}

function asError(value: unknown): ORPCError<string, unknown> {
  if (!(value instanceof ORPCError)) {
    throw new TypeError("expected an ORPCError");
  }
  return value;
}

function unpinnedIds({ tasks }: TaskList): string[] {
  return tasks.filter((task) => !task.pinned).map((task) => task.id);
}

function contextOf(app: INestApplicationContext): HostServices {
  return {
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
  };
}

describe("host router over a message port", () => {
  let app: INestApplicationContext;
  let channel: MessageChannel;
  let client: ContractRouterClient<HostContract>;
  let failures: unknown[];
  let offeredTerminalIds: string[];
  let context: HostServices;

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
    failures = [];
    offeredTerminalIds = [];
    context = contextOf(app);
    const server = new HostRpcServer(hostRouter, ({ error }) => {
      failures.push(error);
    });
    server.acceptTerminalPorts((terminalId, port) => {
      offeredTerminalIds.push(terminalId);
      app.get(TerminalService).offerTerminalPort(terminalId, port);
    });
    server.connect(channel.port2, context);
    const link = new RPCLink({ port: channel.port1 });
    channel.port1.start();
    client = createORPCClient(link);
  }

  beforeEach(async () => {
    await start({});
  });

  afterEach(async () => {
    channel.port1.close();
    await app.close();
  });

  function openOne(index: number): {
    terminal: MessageChannel;
    opening: Promise<null>;
  } {
    const terminal = new MessageChannel();
    const terminalId = `0190a3c2-7b1e-7c00-8000-${String(index).padStart(12, "0")}`;
    channel.port1.postMessage({ type: TERMINAL_PORT_FRAME, terminalId }, [
      terminal.port2,
    ]);
    const opening = client.terminal.open({
      terminalId,
      program: "agent",
      cols: 80,
      rows: 24,
      cwd: null,
    });
    return { terminal, opening };
  }

  it("answers system.info with the boot time", async () => {
    const info = await client.system.info();

    expect(info.version).toBe("9.9.9");
    expect(info.channel).toBe("dev");
    expect(info.bootMs).toBeGreaterThan(0);
  });

  it("answers server.get with no connection while the app is solo", async () => {
    await expect(client.server.get()).resolves.toEqual({
      connections: [],
      shown: null,
    });
  });

  it("answers server.connect with SERVER.UNREACHABLE while no server answers", async () => {
    const { error } = await safe(client.server.connect(CONNECT));

    expect(asError(error).code).toBe(CORE_EXCEPTION_CODES.SERVER_UNREACHABLE);
    await expect(client.server.get()).resolves.toEqual({
      connections: [],
      shown: null,
    });
  });

  it("answers agentProvider.find with the installation it finds", async () => {
    await expect(
      client.agentProvider.find({ agent: "claude" }),
    ).resolves.toEqual({
      installation: { path: "/usr/bin/claude", version: "2.4.1" },
    });
  });

  it("answers agentProvider.models of Claude Code with the four aliases, fast mode on Opus alone", async () => {
    const { models } = await client.agentProvider.models({ agent: "claude" });

    expect(models.map((model) => model.value)).toEqual([
      "fable",
      "opus",
      "sonnet",
      "haiku",
    ]);
    expect(
      models.filter((model) => model.supportsFastMode).map((m) => m.value),
    ).toEqual(["opus"]);
    expect(
      models.find((model) => model.value === "haiku")?.effortLevels,
    ).toEqual([]);
  });

  describe("the preferences", () => {
    const DEFAULTS = {
      theme: "system",
      lightTheme: "light",
      darkTheme: "dark",
      firstLaunch: "pending",
      lastRepo: null,
      model: "opus",
      effort: "high",
      permissionMode: "own",
      fastMode: false,
      agent: null,
      defaultAgent: null,
      agentChoices: {},
      notificationSound: true,
      keepAwake: false,
      reportWriter: "agent",
      reportPostsWithGh: true,
      reportAttachesActions: true,
      currentOrganisation: null,
      shortcuts: {},
    };

    it("answers System for the theme, a pending first launch, no last repo, Opus, a high effort and the user's own settings while the user changed nothing", async () => {
      await expect(client.preference.get()).resolves.toEqual(DEFAULTS);
    });

    it("marks the first launch done, and answers it afterwards", async () => {
      await expect(
        client.preference.set({ name: "firstLaunch", value: "done" }),
      ).resolves.toBeNull();

      await expect(client.preference.get()).resolves.toEqual({
        ...DEFAULTS,
        firstLaunch: "done",
      });
    });

    it("refuses to put the first launch back to pending", async () => {
      const [error] = await safe(
        client.preference.set(
          JSON.parse('{"name":"firstLaunch","value":"pending"}'),
        ),
      );

      expect(asError(error).code).toBe("BAD_REQUEST");
    });

    it("sets the theme, and answers it afterwards", async () => {
      await expect(
        client.preference.set({ name: "theme", value: "dark" }),
      ).resolves.toBeNull();

      await expect(client.preference.get()).resolves.toEqual({
        ...DEFAULTS,
        theme: "dark",
      });
    });

    it("refuses a theme the contract does not name, and keeps the one set", async () => {
      await client.preference.set({ name: "theme", value: "light" });

      const [error] = await safe(
        client.preference.set(JSON.parse('{"name":"theme","value":"sepia"}')),
      );

      expect(asError(error).code).toBe("BAD_REQUEST");
      await expect(client.preference.get()).resolves.toEqual({
        ...DEFAULTS,
        theme: "light",
      });
    });

    it("sets a light and a dark theme, and refuses one of the other mode", async () => {
      await client.preference.set({ name: "lightTheme", value: "paper" });
      await client.preference.set({ name: "darkTheme", value: "nord" });

      const [error] = await safe(
        client.preference.set(
          JSON.parse('{"name":"lightTheme","value":"nord"}'),
        ),
      );

      expect(asError(error).code).toBe("BAD_REQUEST");
      await expect(client.preference.get()).resolves.toEqual({
        ...DEFAULTS,
        lightTheme: "paper",
        darkTheme: "nord",
      });
    });

    it("picks a theme of the other mode with its mode, and refuses a name that is no theme", async () => {
      await client.preference.set({ name: "theme", value: "light" });

      await expect(
        client.preference.pickTheme({ theme: "nord" }),
      ).resolves.toBeNull();
      const [error] = await safe(
        client.preference.pickTheme(JSON.parse('{"theme":"sepia"}')),
      );

      expect(error).toBeInstanceOf(Error);
      await expect(client.preference.get()).resolves.toEqual({
        ...DEFAULTS,
        theme: "dark",
        darkTheme: "nord",
      });
    });

    it("keeps the last repo, the model, the effort, the permission mode and the fast mode, and answers them afterwards", async () => {
      const repo = "0190a3c2-7b1e-7c00-8000-0000000000aa";

      await client.preference.set({ name: "lastRepo", value: repo });
      await client.preference.set({ name: "model", value: "haiku" });
      await client.preference.set({ name: "effort", value: "max" });
      await client.preference.set({ name: "permissionMode", value: "ask" });
      await client.preference.set({ name: "fastMode", value: true });

      await expect(client.preference.get()).resolves.toEqual({
        ...DEFAULTS,
        lastRepo: repo,
        model: "haiku",
        effort: "max",
        permissionMode: "ask",
        fastMode: true,
      });
    });

    it("refuses a permission mode, an effort or a last repo the contract does not name, and a model id that is not one", async () => {
      for (const choice of [
        '{"name":"permissionMode","value":"bypass"}',
        '{"name":"model","value":"--resume"}',
        '{"name":"effort","value":"extreme"}',
        '{"name":"lastRepo","value":"platform"}',
        '{"name":"fastMode","value":"on"}',
      ]) {
        const [error] = await safe(client.preference.set(JSON.parse(choice)));

        expect(asError(error).code).toBe("BAD_REQUEST");
      }
      await expect(client.preference.get()).resolves.toEqual(DEFAULTS);
    });
  });

  describe("the notifications", () => {
    it("answers an unknown permission before the system was asked, then what the test notification learnt", async () => {
      await expect(client.notification.permission()).resolves.toEqual({
        permission: "unknown",
      });

      await expect(client.notification.test()).resolves.toEqual({
        permission: "allowed",
      });
      await expect(client.notification.permission()).resolves.toEqual({
        permission: "allowed",
      });
    });

    it("tells the events this device shows, and keeps a choice", async () => {
      const before = await client.notification.places();
      expect(before).toMatchObject({ tools: [], offered: [] });
      expect(before.deviceEvents).toContain("reply-finished");

      await client.notification.choose({
        tool: null,
        event: "reply-finished",
        isOn: false,
      });

      const after = await client.notification.places();
      expect(after.deviceEvents).toEqual(
        before.deviceEvents.filter((event) => event !== "reply-finished"),
      );
    });

    it("refuses to choose for a tool that gets no notification", async () => {
      const [error] = await safe(
        client.notification.choose({
          tool: "phone/notify",
          event: "comment",
          isOn: true,
        }),
      );

      expect(error).toMatchObject({ code: "NOTIFIER_TOOL.NOT_FOUND" });
    });

    it("opens the system's notification settings", async () => {
      await expect(
        client.notification.openSystemSettings(),
      ).resolves.toBeNull();
    });
  });

  describe("the tasks", () => {
    const [PINNED] = TASK_IDS;

    beforeEach(async () => {
      const fakes = fakeTaskCreationOf(app);
      fakes.git.addRepository({ root: ROOT, userName: "Ada Lovelace" });
      fakes.picker.answer(ROOT);
      const repo = await client.repo.add();
      for (const id of TASK_IDS) {
        await client.task.create({
          orgId: null,
          id,
          prompt: `Task ${id.slice(-1)}`,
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
      await client.task.pin({ taskId: PINNED });
    });

    it("lists the created tasks, the newest first, pinned ones included, each with its repo and its session", async () => {
      const { tasks } = await client.task.list();

      expect(tasks.map((task) => [task.id, task.pinned])).toEqual([
        [TASK_IDS[3], false],
        [TASK_IDS[2], false],
        [TASK_IDS[1], false],
        [PINNED, true],
      ]);
      expect(tasks.at(-1)).toEqual(
        expect.objectContaining({
          title: "Task 1",
          repoName: "platform",
          state: "on",
          sessions: [expect.objectContaining({ status: "idle", state: "on" })],
        }),
      );
    });

    it("moves a task before another, and lists it there afterwards", async () => {
      const [first, second, third] = unpinnedIds(await client.task.list());
      if (first === undefined || second === undefined || third === undefined)
        throw new Error("too few tasks");

      await expect(
        client.task.move({ taskId: third, beforeTaskId: first }),
      ).resolves.toBeNull();

      expect(unpinnedIds(await client.task.list()).slice(0, 3)).toEqual([
        third,
        first,
        second,
      ]);
    });

    it("refuses a move that is not a task id, and one into the other section", async () => {
      const { tasks } = await client.task.list();
      const pinned = tasks.find((task) => task.pinned)?.id ?? "";
      const unpinned = tasks.find((task) => !task.pinned)?.id ?? "";

      const malformed = await safe(
        client.task.move({ taskId: "not-a-task", beforeTaskId: null }),
      );
      const elsewhere = await safe(
        client.task.move({ taskId: unpinned, beforeTaskId: pinned }),
      );

      expect(asError(malformed.error).code).toBe("BAD_REQUEST");
      expect(asError(elsewhere.error).code).toBe(
        CORE_EXCEPTION_CODES.ARGUMENT_INVALID,
      );
      expect(await client.task.list()).toEqual({
        tasks,
        flowConversations: [],
        toolConversations: [],
      });
    });

    it("renames a task, and lists it with its new title", async () => {
      const [first] = unpinnedIds(await client.task.list());
      if (first === undefined) throw new Error("too few tasks");

      await expect(
        client.task.rename({ taskId: first, title: "  Widget theme  " }),
      ).resolves.toBeNull();

      const { tasks } = await client.task.list();
      expect(tasks.find((task) => task.id === first)?.title).toBe(
        "Widget theme",
      );
    });

    it("refuses a blank title, and a task it does not know", async () => {
      const before = await client.task.list();
      const [first] = unpinnedIds(before);

      const blank = await safe(
        client.task.rename({ taskId: first ?? "", title: "  \n " }),
      );
      const unknown = await safe(
        client.task.rename({
          taskId: "00000000-0000-4000-8000-0000000000ff",
          title: "Widget theme",
        }),
      );

      expect(asError(blank.error).code).toBe("BAD_REQUEST");
      expect(asError(unknown.error).code).toBe(
        CORE_EXCEPTION_CODES.ARGUMENT_INVALID,
      );
      expect(await client.task.list()).toEqual(before);
    });

    it("turns a task off, and lists it off", async () => {
      const [first] = unpinnedIds(await client.task.list());
      if (first === undefined) throw new Error("too few tasks");

      await expect(
        client.task.turn({ taskId: first, state: "off" }),
      ).resolves.toBeNull();

      const { tasks } = await client.task.list();
      expect(tasks.find((task) => task.id === first)?.state).toBe("off");
    });

    it("refuses a state it does not know, and a task it does not know", async () => {
      const before = await client.task.list();
      const [first] = unpinnedIds(before);

      const unknownState = await safe(
        client.task.turn({
          taskId: first ?? "",
          state: "paused" as unknown as "off",
        }),
      );
      const unknownTask = await safe(
        client.task.turn({
          taskId: "00000000-0000-4000-8000-0000000000ff",
          state: "off",
        }),
      );

      expect(asError(unknownState.error).code).toBe("BAD_REQUEST");
      expect(asError(unknownTask.error).code).toBe(
        CORE_EXCEPTION_CODES.ARGUMENT_INVALID,
      );
      expect(await client.task.list()).toEqual(before);
    });

    it("pins a task, then unpins it, and lists it in the same place each time", async () => {
      const before = await client.task.list();
      const [first] = unpinnedIds(before);
      if (first === undefined) throw new Error("too few tasks");
      const order = before.tasks.map((task) => task.id);

      await expect(client.task.pin({ taskId: first })).resolves.toBeNull();
      const pinned = await client.task.list();
      expect(pinned.tasks.map((task) => task.id)).toEqual(order);
      expect(pinned.tasks.find((task) => task.id === first)?.pinned).toBe(true);

      await expect(client.task.unpin({ taskId: first })).resolves.toBeNull();
      expect(await client.task.list()).toEqual(before);
    });

    it("refuses to pin or unpin what is not a task id, and a task it does not know", async () => {
      const before = await client.task.list();
      const unknown = "00000000-0000-4000-8000-0000000000ff";

      const malformedPin = await safe(
        client.task.pin({ taskId: "not-a-task" }),
      );
      const malformedUnpin = await safe(
        client.task.unpin({ taskId: "not-a-task" }),
      );
      const unknownPin = await safe(client.task.pin({ taskId: unknown }));
      const unknownUnpin = await safe(client.task.unpin({ taskId: unknown }));

      expect(asError(malformedPin.error).code).toBe("BAD_REQUEST");
      expect(asError(malformedUnpin.error).code).toBe("BAD_REQUEST");
      expect(asError(unknownPin.error).code).toBe(
        CORE_EXCEPTION_CODES.ARGUMENT_INVALID,
      );
      expect(asError(unknownUnpin.error).code).toBe(
        CORE_EXCEPTION_CODES.ARGUMENT_INVALID,
      );
      expect(await client.task.list()).toEqual(before);
    });
  });

  describe("the sessions", () => {
    const SESSION = {
      id: "0190a3c2-7b1e-7c00-9000-000000000001",
      taskId: "00000000-0000-4000-8000-000000000000",
      prompt: "Write the tests\nfor the login",
      model: "opus",
      effort: "high",
      permissionMode: "ask",
      fastMode: false,
    } as const;

    it("creates a session on, idle, titled by the first line of its prompt", async () => {
      await expect(client.session.create(SESSION)).resolves.toEqual({
        session: {
          id: SESSION.id,
          agent: "claude",
          title: "Write the tests",
          status: "idle",
          markedUnread: false,
          state: "on",
          lastActiveAt: expect.stringMatching(/^\d{4}-\d{2}-\d{2}T/u),
          conversationMissing: false,
        },
        flowStep: null,
      });
    });

    it("refuses a prompt longer than 100 000 characters", async () => {
      const { error } = await safe(
        client.session.create({ ...SESSION, prompt: "x".repeat(100_001) }),
      );

      expect(asError(error).code).toBe("BAD_REQUEST");
    });

    it("turns a session off, then refuses to open its terminal with SESSION.OFF", async () => {
      await client.session.create(SESSION);

      await expect(
        client.session.turn({ sessionId: SESSION.id, state: "off" }),
      ).resolves.toBeNull();

      const terminal = new MessageChannel();
      const terminalId = "0190a3c2-7b1e-7c00-8000-000000000101";
      channel.port1.postMessage({ type: TERMINAL_PORT_FRAME, terminalId }, [
        terminal.port2,
      ]);
      const { error } = await safe(
        client.terminal.open({
          terminalId,
          program: "agent",
          cols: 80,
          rows: 24,
          cwd: null,
          taskId: null,
          sessionId: SESSION.id,
        }),
      );
      terminal.port1.close();

      expect(asError(error).code).toBe("SESSION.OFF");
    });

    it("refuses to turn a session it does not have", async () => {
      const { error } = await safe(
        client.session.turn({ sessionId: SESSION.id, state: "on" }),
      );

      expect(asError(error).code).toBe(CORE_EXCEPTION_CODES.ARGUMENT_INVALID);
    });
  });

  describe("when a call fails", () => {
    let frames: string[];

    beforeEach(() => {
      frames = [];
      channel.port1.on("message", (frame: unknown) => {
        frames.push(String(frame));
      });
    });

    async function failWith(
      thrown: unknown,
    ): Promise<ORPCError<string, unknown>> {
      vi.spyOn(app.get(QueryBus), "execute").mockImplementation(() =>
        Promise.reject(thrown),
      );
      const { error } = await safe(client.system.info());
      await vi.waitFor(() => {
        expect(frames.length).toBeGreaterThan(0);
      });
      return asError(error);
    }

    it("sends the code of a known exception and nothing private", async () => {
      const thrown = new ArgumentInvalidException(SECRET, {
        cause: new Error(SECRET),
        metadata: { token: SECRET },
      });

      const error = await failWith(thrown);

      expect(error.code).toBe(CORE_EXCEPTION_CODES.ARGUMENT_INVALID);
      expect(error.message).toBe(CORE_EXCEPTION_CODES.ARGUMENT_INVALID);
      expect(error.data).toBeUndefined();
      expect(frames.join("")).not.toContain("SECRET");
    });

    it("sends the metadata of an exception that says it is public, for the page to read", async () => {
      const holder = {
        orgId: "0193f5a0-7c1e-7a00-8000-000000000001",
        organisation: "Northwind",
        name: "Alex Martin",
        email: "alex@northwind.dev",
      };
      const thrown = new HeldByAnotherMemberException(SECRET, {
        cause: new Error(SECRET),
        metadata: holder,
      });

      const error = await failWith(thrown);

      expect(error.code).toBe("SERVER.OTHER_MEMBER");
      expect(error.data).toEqual(holder);
      expect(exceptionDataOf(error, "SERVER.OTHER_MEMBER")).toEqual(holder);
      expect(frames.join("")).not.toContain("SECRET");
    });

    it("reads no metadata from an exception that keeps it private", async () => {
      const error = await failWith(
        new ArgumentInvalidException(SECRET, { metadata: { token: SECRET } }),
      );

      expect(exceptionDataOf(error, "SERVER.OTHER_MEMBER")).toBeNull();
    });

    it("hands the logger the exception itself, once", async () => {
      const thrown = new ArgumentInvalidException(SECRET);

      await failWith(thrown);

      expect(failures).toEqual([thrown]);
    });

    it("keeps an exception with an unknown code opaque", async () => {
      const thrown = new OffCatalogueException(SECRET);

      const error = await failWith(thrown);

      expect(error.code).toBe("INTERNAL_SERVER_ERROR");
      expect(frames.join("")).not.toContain("OFF.CATALOGUE");
      expect(frames.join("")).not.toContain("SECRET");
      expect(failures).toEqual([thrown]);
    });

    it.each([
      ["a TypeError", new TypeError(SECRET)],
      [
        "a Node error with a code",
        Object.assign(new Error(SECRET), { code: "ECONNREFUSED" }),
      ],
      ["a thrown string", SECRET],
    ])("keeps %s opaque", async (_name, thrown) => {
      const error = await failWith(thrown);

      expect(error.code).toBe("INTERNAL_SERVER_ERROR");
      expect(error.message).toBe("Internal server error");
      expect(frames.join("")).not.toContain("SECRET");
      expect(failures).toEqual([thrown]);
    });

    it("makes a code the contract declares a defined error", async () => {
      const declared = {
        fail: oc.errors({ [CORE_EXCEPTION_CODES.ARGUMENT_INVALID]: {} }),
      };
      const os = implement(declared);
      const router = os.router({
        fail: os.fail.handler(() => {
          throw new ArgumentInvalidException(SECRET);
        }),
      });
      const declaredChannel = new MessageChannel();
      new HostRpcServer(router as never, () => undefined).connect(
        declaredChannel.port2,
        context,
      );
      const link = new RPCLink({ port: declaredChannel.port1 });
      declaredChannel.port1.start();
      const declaredClient: ContractRouterClient<typeof declared> =
        createORPCClient(link);

      const { error } = await safe(declaredClient.fail());
      declaredChannel.port1.close();

      expect(isDefinedError(error)).toBe(true);
    });
  });

  describe("a terminal", () => {
    const TERMINAL_ID = "0190a3c2-7b1e-7c00-8000-000000000001";

    it("takes a terminal port frame out before oRPC, and keeps answering", async () => {
      const terminal = new MessageChannel();

      channel.port1.postMessage(
        { type: TERMINAL_PORT_FRAME, terminalId: TERMINAL_ID },
        [terminal.port2],
      );
      const info = await client.system.info();

      expect(info.version).toBe("9.9.9");
      expect(offeredTerminalIds).toEqual([TERMINAL_ID]);
      expect(failures).toEqual([]);
      terminal.port1.close();
    });

    it("reports a terminal port frame that brings no port", async () => {
      channel.port1.postMessage({
        type: TERMINAL_PORT_FRAME,
        terminalId: TERMINAL_ID,
      });

      await vi.waitFor(() => {
        expect(failures).toHaveLength(1);
      });
      expect(offeredTerminalIds).toEqual([]);
    });

    it("opens, echoes on its own port, resizes and closes", async () => {
      const terminal = new MessageChannel();
      const output: unknown[] = [];
      terminal.port1.on("message", (frame: unknown) => {
        output.push(frame);
      });
      channel.port1.postMessage(
        { type: TERMINAL_PORT_FRAME, terminalId: TERMINAL_ID },
        [terminal.port2],
      );

      await expect(
        client.terminal.open({
          terminalId: TERMINAL_ID,
          program: "agent",
          cols: 80,
          rows: 24,
          cwd: null,
        }),
      ).resolves.toBeNull();
      terminal.port1.postMessage("hello\r");

      await vi.waitFor(() => {
        expect(output).toEqual(["hello\r"]);
      });
      await expect(
        client.terminal.resize({
          terminalId: TERMINAL_ID,
          cols: 100,
          rows: 30,
        }),
      ).resolves.toBeNull();
      await expect(
        client.terminal.close({ terminalId: TERMINAL_ID }),
      ).resolves.toBeNull();
      terminal.port1.close();
    });

    it("attaches a new port to an open terminal, which answers with its screen then echoes", async () => {
      const first = new MessageChannel();
      channel.port1.postMessage(
        { type: TERMINAL_PORT_FRAME, terminalId: TERMINAL_ID },
        [first.port2],
      );
      await client.terminal.open({
        terminalId: TERMINAL_ID,
        program: "agent",
        cols: 80,
        rows: 24,
        cwd: null,
      });
      const second = new MessageChannel();
      const output: unknown[] = [];
      second.port1.on("message", (frame: unknown) => {
        output.push(frame);
      });
      channel.port1.postMessage(
        { type: TERMINAL_PORT_FRAME, terminalId: TERMINAL_ID },
        [second.port2],
      );

      await expect(
        client.terminal.attach({ terminalId: TERMINAL_ID }),
      ).resolves.toBeNull();
      await vi.waitFor(() => {
        expect(output).toEqual([{ snapshot: "" }]);
      });
      second.port1.postMessage("back\r");

      await vi.waitFor(() => {
        expect(output).toEqual([{ snapshot: "" }, "back\r"]);
      });
      await client.terminal.close({ terminalId: TERMINAL_ID });
      first.port1.close();
      second.port1.close();
    });

    it("refuses to open a terminal whose port never came", async () => {
      const { error } = await safe(
        client.terminal.open({
          terminalId: TERMINAL_ID,
          program: "agent",
          cols: 80,
          rows: 24,
          cwd: null,
        }),
      );

      expect(asError(error).code).toBe(CORE_EXCEPTION_CODES.ARGUMENT_INVALID);
    });

    it("refuses the terminal past the limit with a code the sdk knows, and closes its port", async () => {
      const opened: MessageChannel[] = [];
      for (let index = 1; index <= TERMINAL_LIMIT; index += 1) {
        const { terminal, opening } = openOne(index);
        await opening;
        opened.push(terminal);
      }
      const over = openOne(TERMINAL_LIMIT + 1);
      let overClosed = false;
      over.terminal.port1.on("close", () => {
        overClosed = true;
      });

      const { error } = await safe(over.opening);

      const { code } = asError(error);
      expect(code).toBe("TERMINAL.LIMIT_REACHED");
      expect(isExceptionCode(code)).toBe(true);
      await vi.waitFor(() => {
        expect(overClosed).toBe(true);
      });
      for (const terminal of opened) {
        terminal.port1.close();
      }
    });

    it("passes an input of the page's limit to the program, and not one over it", async () => {
      const terminal = new MessageChannel();
      const output: unknown[] = [];
      terminal.port1.on("message", (frame: unknown) => {
        output.push(frame);
      });
      channel.port1.postMessage(
        { type: TERMINAL_PORT_FRAME, terminalId: TERMINAL_ID },
        [terminal.port2],
      );
      await client.terminal.open({
        terminalId: TERMINAL_ID,
        program: "agent",
        cols: 80,
        rows: 24,
        cwd: null,
      });

      terminal.port1.postMessage("x".repeat(MAX_INPUT_CHARS + 1));
      terminal.port1.postMessage("y".repeat(MAX_INPUT_CHARS));

      await vi.waitFor(() => {
        expect(output).toEqual(["y".repeat(MAX_INPUT_CHARS)]);
      });
      terminal.port1.close();
    });
  });

  it("serves a port that only emits, as Electron's MessagePortMain does", async () => {
    const electronLike = new MessageChannel();
    const terminal = new MessageChannel();
    const received: string[] = [];
    const server = new HostRpcServer(hostRouter, ({ error }) => {
      failures.push(error);
    });
    server.acceptTerminalPorts((terminalId) => {
      received.push(terminalId);
    });
    const inner = electronLike.port2;
    server.connect(
      {
        postMessage: (data: unknown) => {
          inner.postMessage(data, []);
        },
        on: (event: string, listener: (value?: { data: unknown }) => void) => {
          if (event === "message") {
            inner.addEventListener("message", (message) => {
              listener({
                data: Reflect.get(message, "data"),
                ports: Reflect.get(message, "ports"),
              } as never);
            });
          } else {
            inner.on(event, () => {
              listener();
            });
          }
        },
        start: () => {
          inner.start();
        },
        close: () => {
          inner.close();
        },
      },
      context,
    );
    const emitterClient: ContractRouterClient<HostContract> = createORPCClient(
      new RPCLink({ port: electronLike.port1 }),
    );
    electronLike.port1.start();

    electronLike.port1.postMessage(
      { type: TERMINAL_PORT_FRAME, terminalId: "emitted" },
      [terminal.port2],
    );
    const info = await emitterClient.system.info();

    expect(info.version).toBe("9.9.9");
    expect(received).toEqual(["emitted"]);
    electronLike.port1.close();
    terminal.port1.close();
  });

  it("agrees with the sdk on the programs a terminal runs and the input it takes", () => {
    expect([...TERMINAL_PROGRAMS].toSorted()).toEqual(
      [...terminalProgramSchema.options].toSorted(),
    );
    expect(PTY_INPUT_MAX_CHARS).toBe(MAX_INPUT_CHARS);
  });

  it.each([
    0,
    1,
    131_072,
    Number.MAX_SAFE_INTEGER,
    2 ** 53,
    -1,
    1.5,
    Number.NaN,
    Number.POSITIVE_INFINITY,
    "1",
    null,
  ])("agrees with the sdk on whether %s is an acknowledgement", (frame) => {
    expect(isAcknowledgement(frame)).toBe(isPageAcknowledgement(frame));
  });

  it("publishes every exception code core declares", () => {
    expect([...EXCEPTION_CODES].toSorted()).toEqual(
      Object.values(CORE_EXCEPTION_CODES).toSorted(),
    );
  });

  it.each([
    ["text that is not JSON", "garbage"],
    ["a number", 42],
    ["null", null],
    ["an object", {}],
    ["bytes that are not JSON", new Uint8Array([1, 2, 3])],
    ["a bad url", '{"i":"1","p":{"u":"bad url"}}'],
  ])("reports %s and keeps answering", async (_name, frame) => {
    channel.port1.postMessage(frame);

    await vi.waitFor(() => {
      expect(failures).toHaveLength(1);
    });
    const info = await client.system.info();
    expect(info.version).toBe("9.9.9");
  });
});
