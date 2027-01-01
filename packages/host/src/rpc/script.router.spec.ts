import { MessageChannel } from "node:worker_threads";

import type { INestApplicationContext } from "@nestjs/common";
import { NestFactory } from "@nestjs/core";
import { CommandBus, EventBus, QueryBus } from "@nestjs/cqrs";
import { createORPCClient, ORPCError, safe } from "@orpc/client";
import { RPCLink } from "@orpc/client/message-port";
import type { ContractRouterClient } from "@orpc/contract";
import { AgentAccountService } from "@repo/core/modules/agent-account/agent-account.service";
import { ArchiveService } from "@repo/core/modules/archive/archive.service";
import { AutomationService } from "@repo/core/modules/automation/automation.service";
import { CommandQuestionService } from "@repo/core/modules/command-question/command-question.service";
import { CostService } from "@repo/core/modules/cost/cost.service";
import { DeviceStorageService } from "@repo/core/modules/device-storage/device-storage.service";
import { DocumentService } from "@repo/core/modules/document/document.service";
import { FlowScriptStepStartedEvent } from "@repo/core/modules/flow/domain/flow-run/flow-script-step-started.event";
import { FlowService } from "@repo/core/modules/flow/flow.service";
import { InsightsService } from "@repo/core/modules/insights/insights.service";
import { LabelService } from "@repo/core/modules/label/label.service";
import { ProblemReportService } from "@repo/core/modules/problem-report/problem-report.service";
import { ScriptService } from "@repo/core/modules/script/script.service";
import { SessionService } from "@repo/core/modules/session/session.service";
import { SyncService } from "@repo/core/modules/sync/sync.service";
import { SystemService } from "@repo/core/modules/system/system.service";
import { TeamService } from "@repo/core/modules/team/team.service";
import { TerminalService } from "@repo/core/modules/terminal/terminal.service";
import { ToolService } from "@repo/core/modules/tool/tool.service";
import { TrustService } from "@repo/core/modules/trust/trust.service";
import {
  type FakeScripts,
  fakeScriptsOf,
  seedFlowRun,
} from "@repo/core/test-utils/script-testing";
import { fakeTaskCreationOf } from "@repo/core/test-utils/task-creation-testing";
import { CommandQuestionFeed } from "@repo/host/command/command-question-feed";
import { CommandWrites } from "@repo/host/command/command-writes";
import { HostModule } from "@repo/host/host.module";
import { hostRouter } from "@repo/host/rpc/host.router";
import { HostRpcServer } from "@repo/host/rpc/rpc.server";
import type { HostContract, ScriptRun } from "@repo/sdk";
import { isExceptionCode } from "@repo/sdk/exception-codes";
import { TERMINAL_PORT_FRAME } from "@repo/sdk/terminal-channel";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

let app: INestApplicationContext;
let channel: MessageChannel;
let client: ContractRouterClient<HostContract>;

const SILENT_KEYCHAIN = {
  encrypt: () => Promise.resolve(null),
  decrypt: () => Promise.resolve(null),
};

function asError(value: unknown): ORPCError<string, unknown> {
  if (!(value instanceof ORPCError)) {
    throw new TypeError("expected an ORPCError");
  }
  return value;
}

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
  server.acceptTerminalPorts((terminalId, port) => {
    app.get(TerminalService).offerTerminalPort(terminalId, port);
  });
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
  const link = new RPCLink({ port: channel.port1 });
  channel.port1.start();
  client = createORPCClient(link);
}

afterEach(async () => {
  channel.port1.close();
  await app.close();
});

describe("the scripts of a task over the host router", () => {
  const ROOT = "/code/platform";
  const TASK_ID = "0190a3c2-7b1e-7c00-8000-000000000001";
  const SESSION = {
    id: "0190a3c2-7b1e-7c00-9000-000000000001",
    model: "opus",
    effort: "high",
    permissionMode: "own",
    fastMode: false,
  } as const;
  const WORKTREE = "/fake/home/Verdikt/worktrees/platform/fix-the-login";
  const LAUNCH = "#!/bin/sh\necho ready\n";
  let fakes: FakeScripts;

  beforeEach(async () => {
    await start();
    const tasks = fakeTaskCreationOf(app);
    tasks.git.addRepository({ root: ROOT, userName: "Ada Lovelace" });
    tasks.picker.answer(ROOT);
    fakes = fakeScriptsOf(app);
    fakes.scripts.write(`${WORKTREE}/.verdikt/launch.sh`, LAUNCH);
    const repo = await client.repo.add();
    await client.task.create({
      orgId: null,
      id: TASK_ID,
      prompt: "Fix the login",
      repoId: repo?.id ?? "",
      session: SESSION,
    });
  });

  async function waiting(): Promise<ScriptRun> {
    let run: ScriptRun | null = null;
    await vi.waitFor(async () => {
      run = await client.script.get({ taskId: TASK_ID, script: "launch" });
      expect(run.state.status).toBe("waiting");
    });
    if (run === null) throw new Error("the script was never read");
    return run;
  }

  function startedPids(): number[] {
    return fakes.processes.rows.flatMap(({ pid }) =>
      pid >= 5000 ? [pid] : [],
    );
  }

  async function launched(): Promise<void> {
    const asked = await waiting();
    await client.script.trust({
      taskId: TASK_ID,
      script: "launch",
      fingerprint: asked.state.question?.fingerprint ?? "",
    });
    const [pid = 0] = startedPids();
    fakes.processes.exit(pid, { code: 0, signal: null, error: null });
    await vi.waitFor(async () => {
      const run = await client.script.get({
        taskId: TASK_ID,
        script: "launch",
      });
      expect(run.state.status).toBe("passed");
    });
  }

  it("reads the script of a flow step and streams its log until it ends", async () => {
    const RUN_ID = "0190a3c2-7b1e-7c00-8000-00000000f10e";
    const PERSONAL = "/fake/home/.verdikt";
    const CHECK = "#!/bin/sh\necho checked\n";
    await launched();
    const before = startedPids();
    await seedFlowRun(app, { runId: RUN_ID, taskId: TASK_ID });
    vi.spyOn(app.get(FlowService), "scriptStepEnded").mockResolvedValue();
    fakes.scripts.write(`${PERSONAL}/scripts/check.sh`, CHECK);
    await expect(
      client.script.step({ runId: RUN_ID, seq: 1, attempt: null }),
    ).resolves.toBeNull();
    await expect(client.script.runs({ runId: RUN_ID })).resolves.toEqual({
      runs: [],
    });

    app.get(EventBus).publish(
      new FlowScriptStepStartedEvent({
        runId: RUN_ID,
        seq: 1,
        round: 1,
        attempt: 0,
        taskId: TASK_ID,
        flow: "check",
        runKey: null,
        stepId: "check",
        variant: null,
        lane: false,
        script: {
          level: "personal",
          root: PERSONAL,
          path: "scripts/check.sh",
          fingerprint: app.get(TrustService).fingerprintOf(CHECK),
          content: CHECK,
        },
        timeoutMs: 60_000,
        argument: "",
        inputs: [],
        declared: null,
        secrets: [],
        steps: {},
        item: null,
      }),
    );
    let pid = 0;
    await vi.waitFor(() => {
      pid = startedPids().find((started) => !before.includes(started)) ?? 0;
      expect(pid).toBeGreaterThan(0);
    });
    const changes = await client.script.watchStep({
      runId: RUN_ID,
      seq: 1,
      attempt: null,
      after: 0,
    });
    fakes.processes.write(pid, { stream: "out", text: "checked\n" });
    const seen: unknown[] = [];
    for await (const change of changes) {
      seen.push(change);
      if (change.log.lines.length > 0) {
        fakes.processes.exit(pid, { code: 0, signal: null, error: null });
      }
    }

    expect(seen).toContainEqual(
      expect.objectContaining({
        status: "running",
        log: {
          lines: [{ n: 0, stream: "out", text: "checked" }],
          dropped: 0,
          next: 1,
        },
      }),
    );
    await expect(
      client.script.step({ runId: RUN_ID, seq: 1, attempt: null }),
    ).resolves.toEqual({
      id: `${RUN_ID}/1/0`,
      runId: RUN_ID,
      seq: 1,
      attempt: 0,
      script: "scripts/check.sh",
      status: "success",
      starting: false,
      ending: "code",
      exitCode: 0,
      signal: null,
      pathSeen: null,
      missingCommand: null,
      log: {
        lines: [{ n: 0, stream: "out", text: "checked" }],
        dropped: 0,
        next: 1,
      },
      diff: null,
      startedAt: expect.any(String),
      endedAt: expect.any(String),
      worktree: "~/Verdikt/worktrees/platform/fix-the-login",
      port: 4300,
    });
    await expect(client.script.runs({ runId: RUN_ID })).resolves.toEqual({
      runs: [
        {
          seq: 1,
          attempt: 0,
          ending: "code",
          exitCode: 0,
          startedAt: expect.any(String),
          endedAt: expect.any(String),
        },
      ],
    });
  });

  it("asks before launch runs, with the whole script, the repo and the worktree, and no ports yet", async () => {
    await expect(waiting()).resolves.toEqual({
      taskId: TASK_ID,
      script: "launch",
      repoName: "platform",
      worktree: "~/Verdikt/worktrees/platform/fix-the-login",
      file: ".verdikt/launch.sh",
      port: null,
      state: {
        status: "waiting",
        question: {
          kind: "first",
          fingerprint: expect.stringMatching(/^[0-9a-f]{64}$/u),
          lineCount: 2,
          content: LAUNCH,
          diff: null,
        },
        runningSince: null,
        end: null,
      },
      lines: [],
      dropped: 0,
      next: 0,
    });
  });

  it("runs launch once trusted, streams its log, and runs it again when asked", async () => {
    const asked = await waiting();

    const running = await client.script.trust({
      taskId: TASK_ID,
      script: "launch",
      fingerprint: asked.state.question?.fingerprint ?? "",
    });
    const [pid] = fakes.processes.rows
      .filter((row) => row.pid >= 5000)
      .map((row) => row.pid);
    const changes = await client.script.watchRun({
      taskId: TASK_ID,
      script: "launch",
      after: running.next,
    });
    fakes.processes.write(pid ?? 0, { stream: "out", text: "ready\n" });
    const seen: unknown[] = [];
    for await (const change of changes) {
      seen.push(change);
      if (change.lines.length > 0) {
        fakes.processes.exit(pid ?? 0, {
          code: 0,
          signal: null,
          error: null,
        });
      }
    }
    const again = await client.script.run({
      taskId: TASK_ID,
      script: "launch",
    });

    expect(running.state.status).toBe("running");
    expect(seen.at(0)).toEqual({
      state: {
        status: "running",
        question: null,
        runningSince: expect.any(String),
        end: null,
      },
      port: 4300,
      lines: [],
      dropped: 0,
      next: 0,
    });
    expect(seen).toContainEqual({
      state: null,
      port: null,
      lines: [{ n: 0, stream: "out", text: "ready" }],
      dropped: 0,
      next: 1,
    });
    expect(seen.at(-1)).toMatchObject({
      state: { status: "passed", end: { exitCode: 0 } },
    });
    expect(again.state.status).toBe("running");
  });

  it("runs nothing when the user declines", async () => {
    await waiting();

    const declined = await client.script.decline({
      taskId: TASK_ID,
      script: "launch",
    });

    expect(declined.state.status).toBe("declined");
    expect(fakes.processes.spawned).toEqual([]);
  });

  async function passedOnce(): Promise<void> {
    const asked = await waiting();
    await client.script.trust({
      taskId: TASK_ID,
      script: "launch",
      fingerprint: asked.state.question?.fingerprint ?? "",
    });
    const [pid] = fakes.processes.rows
      .filter((row) => row.pid >= 5000)
      .map((row) => row.pid);
    fakes.processes.exit(pid ?? 0, { code: 0, signal: null, error: null });
    await vi.waitFor(async () => {
      const run = await client.script.get({
        taskId: TASK_ID,
        script: "launch",
      });
      expect(run.state.status).toBe("passed");
    });
  }

  it("asks about a changed script with its diff", async () => {
    await passedOnce();
    fakes.scripts.write(
      `${WORKTREE}/.verdikt/launch.sh`,
      "#!/bin/sh\necho set\n",
    );

    const asked = await client.script.run({
      taskId: TASK_ID,
      script: "launch",
    });

    expect(asked.state.question).toMatchObject({
      kind: "changed",
      diff: {
        added: 1,
        removed: 1,
        lines: [
          { change: "same", before: 1, after: 1, text: "#!/bin/sh" },
          { change: "removed", before: 2, after: null, text: "echo ready" },
          { change: "added", before: null, after: 2, text: "echo set" },
        ],
      },
    });
  });

  it("lists the repos with the scripts they trust, and drops a repo once revoked", async () => {
    await passedOnce();

    const trusted = await client.script.trusted();
    const revoked = await client.script.revoke({
      repoId: trusted.repos[0]?.repoId ?? "",
    });
    const after = await client.script.trusted();

    expect(trusted).toEqual({
      repos: [
        {
          repoId: expect.any(String),
          name: "platform",
          scripts: [{ script: "launch", file: ".verdikt/launch.sh" }],
          flows: [],
          flowScripts: [],
          tools: [],
          mcpServers: [],
        },
      ],
      personalFlows: [],
      personalTools: [],
      personalMcpServers: [],
      portRangeSize: 10,
    });
    expect(revoked).toBeNull();
    expect(after.repos).toEqual([]);
  });

  it("refuses to revoke a repo it does not know, with a code the sdk knows", async () => {
    const { error } = await safe(
      client.script.revoke({ repoId: "0190a3c2-7b1e-7c00-8000-0000000000ff" }),
    );

    expect(asError(error).code).toBe("REPO.GONE");
  });

  it("refuses the scripts of a task without a ready worktree, with a code the sdk knows", async () => {
    const { error } = await safe(
      client.script.get({
        taskId: "0190a3c2-7b1e-7c00-8000-000000000009",
        script: "launch",
      }),
    );

    expect(asError(error).code).toBe("SCRIPT.WORKTREE_NOT_READY");
  });

  it("opens the task's shell once launch passed, and refuses it before with a code the sdk knows", async () => {
    await waiting();
    const openShell = (index: number): Promise<null> => {
      const terminal = new MessageChannel();
      const terminalId = `0190a3c2-7b1e-7c00-8000-00000000010${String(index)}`;
      channel.port1.postMessage({ type: TERMINAL_PORT_FRAME, terminalId }, [
        terminal.port2,
      ]);
      return client.terminal.open({
        terminalId,
        program: "shell",
        taskId: TASK_ID,
        cwd: null,
        cols: 80,
        rows: 24,
      });
    };

    const { error } = await safe(openShell(1));
    await passedOnce();
    const opened = await openShell(2);

    const { code } = asError(error);
    expect(code).toBe("SCRIPT.LAUNCH_NOT_PASSED");
    expect(isExceptionCode(code)).toBe(true);
    expect(opened).toBeNull();
    await client.terminal.close({
      terminalId: "0190a3c2-7b1e-7c00-8000-000000000102",
    });
  });

  it("turns a task off, and its teardown reads as starting at once, then asks before it runs", async () => {
    await waiting();
    fakes.scripts.write(`${WORKTREE}/.verdikt/teardown.sh`, LAUNCH);
    const read = fakes.scripts.read.bind(fakes.scripts);
    const gate = Promise.withResolvers<void>();
    vi.spyOn(fakes.scripts, "read").mockImplementationOnce(async (input) => {
      await gate.promise;
      return read(input);
    });

    const turned = await client.task.turn({ taskId: TASK_ID, state: "off" });
    const starting = await client.script.get({
      taskId: TASK_ID,
      script: "teardown",
    });
    gate.resolve();

    expect(turned).toBeNull();
    expect(starting.state.status).toBe("starting");
    await vi.waitFor(async () => {
      const run = await client.script.get({
        taskId: TASK_ID,
        script: "teardown",
      });
      expect(run.state).toMatchObject({
        status: "waiting",
        question: { kind: "first", content: LAUNCH },
      });
    });
  });

  it("turns a task back on, and its launch reads as starting at once, not as the run before", async () => {
    await passedOnce();
    await client.task.turn({ taskId: TASK_ID, state: "off" });
    await vi.waitFor(async () => {
      const run = await client.script.get({
        taskId: TASK_ID,
        script: "teardown",
      });
      expect(run.state.status).toBe("absent");
    });
    const read = fakes.scripts.read.bind(fakes.scripts);
    const gate = Promise.withResolvers<void>();
    vi.spyOn(fakes.scripts, "read").mockImplementationOnce(async (input) => {
      await gate.promise;
      return read(input);
    });

    const turned = await client.task.turn({ taskId: TASK_ID, state: "on" });
    const starting = await client.script.get({
      taskId: TASK_ID,
      script: "launch",
    });
    gate.resolve();

    expect(turned).toBeNull();
    expect(starting.state.status).toBe("starting");
    await vi.waitFor(async () => {
      const run = await client.script.get({
        taskId: TASK_ID,
        script: "launch",
      });
      expect(run.state.status).toBe("running");
    });
  });
});
