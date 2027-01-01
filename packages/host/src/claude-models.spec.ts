import { chmodSync, mkdirSync, writeFileSync } from "node:fs";
import { mkdtemp, readdir, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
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
import { TerminalService } from "@repo/core/modules/terminal/terminal.service";
import { ToolService } from "@repo/core/modules/tool/tool.service";
import { CommandQuestionFeed } from "@repo/host/command/command-question-feed";
import { CommandWrites } from "@repo/host/command/command-writes";
import { HostModule } from "@repo/host/host.module";
import { hostRouter } from "@repo/host/rpc/host.router";
import { HostRpcServer } from "@repo/host/rpc/rpc.server";
import {
  CLAUDE_PRINT_ENV,
  type ClaudePrintScenario,
  type ClaudeTitleScenario,
  fakeClaudePrint,
  probeStartsIn,
  titleStartsIn,
} from "@repo/host/test/claude-print";
import { registeredPids } from "@repo/host/test/process-probe";
import type { HostContract } from "@repo/sdk";
import { TERMINAL_PORT_FRAME } from "@repo/sdk/terminal-channel";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const SILENT_KEYCHAIN = {
  encrypt: () => Promise.resolve(null),
  decrypt: () => Promise.resolve(null),
};

const TEST_TIMEOUT_MS = 20_000;

const SCENARIO: ClaudePrintScenario = {
  models: [
    {
      value: "default",
      displayName: "Default (recommended)",
      description: "Opus 5.5",
      supportedEffortLevels: null,
      supportsFastMode: false,
      disabled: false,
      resolvedModel: null,
    },
    {
      value: "opus",
      displayName: "Opus 5.5",
      description: "Most capable",
      supportedEffortLevels: ["low", "medium", "high"],
      supportsFastMode: true,
      disabled: false,
      resolvedModel: null,
    },
    {
      value: "claude-opus-4-8",
      displayName: "Opus 4.8",
      description: "Legacy",
      supportedEffortLevels: ["low", "high"],
      supportsFastMode: true,
      disabled: false,
      resolvedModel: null,
    },
    {
      value: "claude-sonnet-4-6",
      displayName: "Sonnet 4.6",
      description: null,
      supportedEffortLevels: null,
      supportsFastMode: false,
      disabled: true,
      resolvedModel: null,
    },
  ],
  appliedModel: "claude-opus-4-8",
  ownSettings: null,
  silent: false,
};

type Host = {
  app: INestApplicationContext;
  channel: MessageChannel;
  client: ContractRouterClient<HostContract>;
};

let directory: string;
let stateFile: string;
let hosts: Host[];

function installClaude(): string {
  const bin = join(directory, "bin");
  mkdirSync(bin, { recursive: true });
  const script = join(bin, "claude");
  writeFileSync(
    script,
    [
      "#!/bin/sh",
      `if [ "$1" = "--version" ]; then echo '2.4.1 (Claude Code)'; exit 0; fi`,
      `if [ "$1" = "-p" ]; then exec '${process.execPath}' '${fakeClaudePrint}' "$@"; fi`,
      `echo "$@" >> '${join(directory, "claude-starts.log")}'`,
      "exit 64",
      "",
    ].join("\n"),
  );
  chmodSync(script, 0o755);
  return bin;
}

function useScenario(
  scenario: ClaudePrintScenario | ClaudeTitleScenario | null,
): void {
  const file = join(directory, "scenario.json");
  if (scenario !== null) {
    writeFileSync(file, JSON.stringify(scenario));
  }
  vi.stubEnv(CLAUDE_PRINT_ENV.scenario, scenario === null ? "" : file);
}

async function startHost(): Promise<Host> {
  const app = await NestFactory.createApplicationContext(
    HostModule.forRoot({
      env: {
        VERDIKT_APP_VERSION: "9.9.9",
        VERDIKT_HOST_ADAPTERS: "native",
        VERDIKT_SHELL_ENV: "skip",
        VERDIKT_DB_PATH: join(directory, "app.db"),
      },
      run: null,
      cipher: SILENT_KEYCHAIN,
      testServerFile: null,
    }),
    { logger: false },
  );
  app.get(SystemService).markReady();
  const channel = new MessageChannel();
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
  channel.port1.start();
  const host = {
    app,
    channel,
    client: createORPCClient<ContractRouterClient<HostContract>>(
      new RPCLink({ port: channel.port1 }),
    ),
  };
  hosts.push(host);
  return host;
}

const TASK_ID = "0190a3c2-7b1e-7c00-9000-0000000000aa";

async function sessionOf(
  { client }: Host,
  { id, model }: { id: string; model: string },
): Promise<void> {
  await client.session.create({
    id,
    taskId: TASK_ID,
    prompt: "Write the tests",
    model,
    effort: "max",
    permissionMode: "own",
    fastMode: true,
  });
}

function settingsOf(args: readonly string[]): unknown {
  return JSON.parse(args[args.indexOf("--settings") + 1] ?? "null");
}

function openTerminalOf(
  { channel, client }: Host,
  sessionId: string,
): Promise<unknown> {
  const terminal = new MessageChannel();
  const terminalId = `0190a3c2-7b1e-7c00-8000-${sessionId.slice(-12)}`;
  channel.port1.postMessage({ type: TERMINAL_PORT_FRAME, terminalId }, [
    terminal.port2,
  ]);
  return client.terminal
    .open({
      terminalId,
      program: "agent",
      cols: 80,
      rows: 24,
      cwd: null,
      taskId: null,
      sessionId,
    })
    .finally(() => {
      terminal.port1.close();
    });
}

async function stopHost(host: Host): Promise<void> {
  hosts = hosts.filter((running) => running !== host);
  host.channel.port1.close();
  await host.app.close();
}

beforeEach(async () => {
  directory = await mkdtemp(join(tmpdir(), "verdikt-claude-models-"));
  stateFile = join(directory, "probes.ndjson");
  hosts = [];
  vi.stubEnv("PATH", `${installClaude()}:/usr/bin:/bin`);
  vi.stubEnv(CLAUDE_PRINT_ENV.state, stateFile);
});

afterEach(async () => {
  for (const host of hosts) {
    await stopHost(host);
  }
  vi.unstubAllEnvs();
  await rm(directory, { recursive: true, force: true });
});

describe("the model list a native host reads from claude", () => {
  it(
    "probes claude, merges and keeps its list beside app.db, and leaves no process behind",
    async () => {
      useScenario(SCENARIO);
      const { client } = await startHost();

      await expect(
        client.agentProvider.models({ agent: "claude" }),
      ).resolves.toMatchObject({
        complete: false,
      });
      const fresh = await client.agentProvider.models({
        agent: "claude",
        fresh: true,
      });

      expect(fresh.complete).toBe(true);
      expect(fresh.models.map((model) => model.value)).toEqual([
        "fable",
        "opus",
        "sonnet",
        "haiku",
        "claude-opus-4-8",
        "claude-sonnet-4-6",
      ]);
      expect(fresh.models.find((model) => model.value === "opus")).toEqual({
        value: "opus",
        displayName: "Opus",
        description: "For complex tasks",
        effortLevels: ["low", "medium", "high"],
        supportsFastMode: true,
        isDefault: false,
        disabled: false,
        version: "5.5",
        older: false,
        resolvedModel: null,
      });
      expect(
        fresh.models.filter((model) => model.isDefault).map((m) => m.value),
      ).toEqual(["claude-opus-4-8"]);
      expect(
        fresh.models.find((model) => model.value === "claude-sonnet-4-6")
          ?.disabled,
      ).toBe(true);

      expect(probeStartsIn(stateFile)).toEqual([
        {
          args: [
            "-p",
            "--input-format",
            "stream-json",
            "--output-format",
            "stream-json",
            "--verbose",
            "--no-session-persistence",
            "--strict-mcp-config",
            "--settings",
            '{"disableAllHooks":true}',
          ],
          cwd: "/",
        },
      ]);
      const kept: unknown = JSON.parse(
        await readFile(join(directory, "claude-models.json"), "utf8"),
      );
      expect(kept).toMatchObject({
        version: 1,
        claude: { path: join(directory, "bin", "claude"), version: "2.4.1" },
        defaultModel: "claude-opus-4-8",
      });
      await vi.waitFor(
        () => {
          expect(registeredPids(directory)).toEqual([]);
        },
        { timeout: 5000, interval: 50 },
      );
    },
    TEST_TIMEOUT_MS,
  );

  it(
    "answers the kept list at the next launch, with no probe",
    async () => {
      useScenario(SCENARIO);
      const first = await startHost();
      const fresh = await first.client.agentProvider.models({
        agent: "claude",
        fresh: true,
      });
      await stopHost(first);

      const { client } = await startHost();

      await expect(
        client.agentProvider.models({ agent: "claude", fresh: false }),
      ).resolves.toEqual(fresh);
      expect(probeStartsIn(stateFile)).toHaveLength(1);
    },
    TEST_TIMEOUT_MS,
  );

  it(
    "answers the four aliases and forgets the kept list when claude is too old to list its models",
    async () => {
      useScenario(SCENARIO);
      const first = await startHost();
      await first.client.agentProvider.models({ agent: "claude", fresh: true });
      await stopHost(first);
      useScenario(null);

      const { client } = await startHost();
      const fresh = await client.agentProvider.models({
        agent: "claude",
        fresh: true,
      });

      expect(fresh.complete).toBe(false);
      expect(fresh.models.map((model) => model.value)).toEqual([
        "fable",
        "opus",
        "sonnet",
        "haiku",
      ]);
      expect(await readdir(directory)).not.toContain("claude-models.json");
      expect(probeStartsIn(stateFile)).toHaveLength(2);
    },
    TEST_TIMEOUT_MS,
  );

  it(
    "refuses to start a session whose model the last list no longer offers, and starts no claude",
    async () => {
      useScenario(SCENARIO);
      const host = await startHost();
      await host.client.agentProvider.models({ agent: "claude", fresh: true });
      const gone = "0190a3c2-7b1e-7c00-9000-000000000001";
      const disabled = "0190a3c2-7b1e-7c00-9000-000000000002";
      await sessionOf(host, { id: gone, model: "claude-sonnet-4-5" });
      await sessionOf(host, { id: disabled, model: "claude-sonnet-4-6" });

      await expect(openTerminalOf(host, gone)).rejects.toMatchObject({
        code: "AGENT.MODEL_NOT_LISTED",
      });
      await expect(openTerminalOf(host, disabled)).rejects.toMatchObject({
        code: "AGENT.MODEL_NOT_LISTED",
      });
      expect(await readdir(directory)).not.toContain("claude-starts.log");
      await vi.waitFor(
        () => {
          expect(registeredPids(directory)).toEqual([]);
        },
        { timeout: 5000, interval: 50 },
      );
    },
    TEST_TIMEOUT_MS,
  );

  it.each([
    { ownSettings: { theme: "dark" }, theme: "auto", hooksOff: false },
    {
      ownSettings: { theme: "custom:mine", disableAllHooks: true },
      theme: null,
      hooksOff: true,
    },
    { ownSettings: null, theme: null, hooksOff: false },
  ])(
    "starts claude with the theme $theme over the user's own settings $ownSettings, and says its hooks are off: $hooksOff",
    async ({ ownSettings, theme, hooksOff }) => {
      useScenario({ ...SCENARIO, ownSettings });
      const host = await startHost();
      const fresh = await host.client.agentProvider.models({
        agent: "claude",
        fresh: true,
      });
      const id = "0190a3c2-7b1e-7c00-9000-000000000005";
      await sessionOf(host, { id, model: "opus" });

      const start = await host.app.get(SessionService).startOf(id);

      expect(fresh.hooksOff).toBe(hooksOff);
      expect(settingsOf(start.args)).toHaveProperty("hooks.Stop");
      expect((settingsOf(start.args) as { theme?: string }).theme ?? null).toBe(
        theme,
      );
    },
    TEST_TIMEOUT_MS,
  );

  it(
    "starts an offered model with the effort its row uses and the fast mode it supports",
    async () => {
      useScenario(SCENARIO);
      const host = await startHost();
      await host.client.agentProvider.models({ agent: "claude", fresh: true });
      const opus = "0190a3c2-7b1e-7c00-9000-000000000003";
      const legacy = "0190a3c2-7b1e-7c00-9000-000000000004";
      await sessionOf(host, { id: opus, model: "opus[1m]" });
      await sessionOf(host, { id: legacy, model: "claude-opus-4-8" });
      const sessions = host.app.get(SessionService);

      const opusStart = await sessions.startOf(opus);
      const legacyStart = await sessions.startOf(legacy);

      expect(opusStart.command).toBe(join(directory, "bin", "claude"));
      expect(opusStart.args).toEqual(
        expect.arrayContaining(["--model", "opus[1m]", "--effort", "high"]),
      );
      expect(settingsOf(opusStart.args)).toMatchObject({ fastMode: true });
      expect(legacyStart.args).toEqual(
        expect.arrayContaining(["--effort", "high"]),
      );
      expect(settingsOf(legacyStart.args)).toMatchObject({ fastMode: true });
    },
    TEST_TIMEOUT_MS,
  );
});

async function titleOf(host: Host, sessionId: string): Promise<string> {
  const sessions = await host.app.get(SessionService).forTasks([TASK_ID]);
  return (
    sessions.get(TASK_ID)?.find((session) => session.id === sessionId)?.title ??
    ""
  );
}

describe("the short title a native host asks claude for", () => {
  const LONG_PROMPT = `Fix the login page, which crashes on Safari\n${"See the logs. ".repeat(10)}`;

  it(
    "asks claude -p once, from /, with Haiku, no session kept, its entrypoint set and the prompt on its input, and the session takes the title",
    async () => {
      useScenario({ title: "Login crash on Safari", titleDelayMs: 0 });
      const host = await startHost();
      const id = "0190a3c2-7b1e-7c00-9000-000000000005";

      await host.client.session.create({
        id,
        taskId: TASK_ID,
        prompt: LONG_PROMPT,
        model: "opus",
        effort: "high",
        permissionMode: "own",
        fastMode: false,
      });

      await vi.waitFor(
        async () => {
          await expect(titleOf(host, id)).resolves.toBe(
            "Login crash on Safari",
          );
        },
        { timeout: 10_000, interval: 50 },
      );
      const [start, ...others] = titleStartsIn(stateFile);
      expect(others).toEqual([]);
      expect(start?.cwd).toBe("/");
      expect(start?.prompt).toBe(
        `<message>\n${LONG_PROMPT.trim()}\n</message>\n\nTitle of the message above, in its language, without answering it:`,
      );
      expect(start?.entrypoint).toBe("sdk-cli");
      expect(start?.args).toEqual(
        expect.arrayContaining([
          "-p",
          "--model",
          "haiku",
          "--no-session-persistence",
          "--strict-mcp-config",
        ]),
      );
      expect(start?.args).not.toContain("--bare");
      expect(probeStartsIn(stateFile)).toEqual([]);
      await vi.waitFor(
        () => {
          expect(registeredPids(directory)).toEqual([]);
        },
        { timeout: 5000, interval: 50 },
      );
    },
    TEST_TIMEOUT_MS,
  );

  it(
    "counts a probe and a title call apart, and keeps the first line when claude gives no title",
    async () => {
      useScenario(SCENARIO);
      const host = await startHost();
      const id = "0190a3c2-7b1e-7c00-9000-000000000006";
      await host.client.agentProvider.models({ agent: "claude", fresh: true });

      await sessionOf(host, { id, model: "opus" });

      await vi.waitFor(
        () => {
          expect(titleStartsIn(stateFile)).toHaveLength(1);
        },
        { timeout: 10_000, interval: 50 },
      );
      expect(probeStartsIn(stateFile)).toHaveLength(1);
      await vi.waitFor(
        () => {
          expect(registeredPids(directory)).toEqual([]);
        },
        { timeout: 5000, interval: 50 },
      );
      await expect(titleOf(host, id)).resolves.toBe("Write the tests");
    },
    TEST_TIMEOUT_MS,
  );
});
