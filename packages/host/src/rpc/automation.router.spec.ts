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
import { fakeFlowDiskOf } from "@repo/core/test-utils/flow-testing";
import { fakeSkillDiskOf } from "@repo/core/test-utils/skill-testing";
import { fakeTaskCreationOf } from "@repo/core/test-utils/task-creation-testing";
import {
  fakeToolDiskOf,
  PERSONAL_TOOLS,
} from "@repo/core/test-utils/tool-testing";
import { CommandQuestionFeed } from "@repo/host/command/command-question-feed";
import { CommandWrites } from "@repo/host/command/command-writes";
import { HostModule } from "@repo/host/host.module";
import { hostRouter } from "@repo/host/rpc/host.router";
import { HostRpcServer } from "@repo/host/rpc/rpc.server";
import type { HostContract } from "@repo/sdk";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const ROOT = "/code/platform";
const TOKEN = "xoxb-planted-router-secret-6604";
const OPEN_KEYCHAIN = {
  encrypt: (plain: string) => Promise.resolve(plain),
  decrypt: (cipher: string) => Promise.resolve(cipher),
};
const REPORT = [
  "inputs:",
  "  client: { type: text, required: true, label: Client }",
  "  token: { type: text, secret: true }",
  "steps:",
  "  - id: fetch",
  "    run: ./scripts/fetch.sh",
  "  - id: review",
  "    ask: Send the report?",
  "",
].join("\n");

describe("the automation routes", () => {
  let app: INestApplicationContext;
  let channel: MessageChannel;
  let client: ContractRouterClient<HostContract>;
  let repoId: string;

  beforeEach(async () => {
    app = await NestFactory.createApplicationContext(
      HostModule.forRoot({
        env: { VERDIKT_APP_VERSION: "9.9.9", VERDIKT_HOST_ADAPTERS: "fake" },
        run: null,
        cipher: OPEN_KEYCHAIN,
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
      labels: app.get(LabelService),
      costs: app.get(CostService),
      insights: app.get(InsightsService),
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
    repoId = (await client.repo.add())?.id ?? "";
    fakeFlowDiskOf(app).put(`${ROOT}/.verdikt/flows`, [
      { name: "report", text: REPORT },
    ]);
    fakeFlowDiskOf(app).putScripts(ROOT, {
      "scripts/fetch.sh": "#!/bin/sh\necho fetch\n",
    });
  });

  afterEach(async () => {
    channel.port1.close();
    await app.close();
  });

  const form = (inputs: Record<string, string>) => ({
    orgId: null,
    name: "Client report",
    flow: { level: "project" as const, name: "report" },
    repoId,
    launchText: null,
    inputs,
    starts: { kind: "schedule" as const, cron: "0 8 * * *" },
  });

  async function created(): Promise<string> {
    const { automation } = await client.automation.create(
      form({ client: "acme", token: TOKEN }),
    );
    if (automation === null) {
      throw new Error("the automation was refused");
    }
    return automation.automation.id;
  }

  it("creates an automation without giving its secret answer back, and answers with the error of each field", async () => {
    const refused = await client.automation.create({
      ...form({}),
      starts: { kind: "schedule", cron: "@daily" },
    });
    expect(refused).toMatchObject({
      automation: null,
      errors: {
        inputs: [{ name: "client", label: "Client", kind: "missing" }],
        cron: { reason: "nickname", part: null, value: "@daily" },
      },
    });

    const id = await created();
    const { automation: read } = await client.automation.get({ id });
    expect(read).toMatchObject({
      automation: {
        flow: { id: `project:${ROOT}:report` },
        enabled: true,
        runsHere: true,
        repoMissing: false,
        missingSecrets: [],
      },
      launchText: null,
      inputs: { client: "acme" },
      secretInputs: [{ name: "token", kept: true }],
    });
    expect(JSON.stringify(read)).not.toContain(TOKEN);
  });

  it("keeps the launch text of a flow that takes one, and says when it is missing", async () => {
    fakeFlowDiskOf(app).put(`${ROOT}/.verdikt/flows`, [
      { name: "digest", text: "steps:\n  - skill: digest\n" },
    ]);
    fakeSkillDiskOf(app).put(`${ROOT}/.claude/skills`, [
      { folder: "digest", text: "---\nname: digest\n---\nSum it up." },
    ]);
    const digest = {
      ...form({}),
      flow: { level: "project" as const, name: "digest" },
    };

    expect(await client.automation.create(digest)).toMatchObject({
      automation: null,
      errors: { launchText: "missing" },
    });
    expect(
      await client.automation.create({ ...digest, launchText: "last week" }),
    ).toMatchObject({ automation: { launchText: "last week" }, errors: null });
  });

  it("runs now, shows the script that holds the run, starts it once approved, and lists it", async () => {
    const id = await created();
    const { occurrence: run } = await client.automation.runNow({ id });
    expect(run).toMatchObject({ status: "starting", trigger: "manual" });
    const held = await vi.waitFor(async () => {
      const detail = await client.automation.occurrence({ id: run?.id ?? "" });
      if (detail.occurrence?.status !== "held") {
        throw new Error("the run is not held yet");
      }
      return { ...detail, occurrence: detail.occurrence };
    });
    expect(held).toMatchObject({
      occurrence: { hold: { reason: "scripts" }, task: null },
      questions: [{ script: "scripts/fetch.sh", reason: "new" }],
    });

    const { occurrence: approved } = await client.automation.approve({
      id: held.occurrence.id,
      shown: held.questions.map(({ root, script, fingerprint }) => ({
        root,
        script,
        fingerprint,
      })),
      shownTools: [],
      shownFlowTrusts: [],
    });

    expect(approved).toMatchObject({ status: "starting", hold: null });
    const started = await vi.waitFor(async () => {
      const { occurrence } = await client.automation.occurrence({
        id: held.occurrence.id,
      });
      expect(occurrence).toMatchObject({ task: { place: "live" } });
      return occurrence;
    });
    expect(await client.automation.list({ orgId: null })).toMatchObject({
      automations: [{ id, runs: [{ id: started?.id }] }],
    });
    expect(
      await client.automation.occurrences({
        automationId: id,
        after: null,
        limit: 50,
      }),
    ).toMatchObject({
      occurrences: [{ id: started?.id }],
      total: 1,
      next: null,
    });
    expect(
      await client.automation.runsOfTasks({
        taskIds: [started?.task?.id ?? ""],
      }),
    ).toMatchObject({
      runs: [{ automationId: id, automationRemoved: false, eventTitle: null }],
    });
    expect(await client.task.list()).toMatchObject({
      tasks: [{ id: started?.task?.id }],
      automationRuns: [started?.task?.id],
    });
  });

  it("refuses an event for a secret, and a run without the event the flow needs", async () => {
    const starts = {
      kind: "tool" as const,
      tool: { level: "personal" as const, name: "ready-tickets" },
      values: {},
      whose: { kind: "everyone" as const },
      everyMinutes: 1,
    };
    const filledBy = (inputs: Record<string, string>) => ({
      ...form({}),
      starts: { ...starts, fills: { inputs, launchText: null } },
    });
    expect(
      await client.automation.create(
        filledBy({ client: "title", token: "title" }),
      ),
    ).toMatchObject({
      automation: null,
      errors: { inputs: [{ name: "token", kind: "not-for-events" }] },
    });

    const { automation } = await client.automation.create(
      filledBy({ client: "title" }),
    );
    expect(automation?.needsEvent).toBe(true);
    await expect(
      client.automation.runNow({ id: automation?.automation.id ?? "" }),
    ).rejects.toMatchObject({ code: "AUTOMATION.NEEDS_EVENT" });
  });

  it("offers a tool that starts automations, says that nobody trusted it, and trusts only what was shown", async () => {
    fakeToolDiskOf(app).put(
      `${PERSONAL_TOOLS}/ready-tickets.py`,
      "# Finds the tickets.\n# trigger: true\n# secrets: [TICKET_KEY]\n# outputs: [by, url]\n",
    );
    const { tools } = await client.tool.triggers();
    expect(tools).toMatchObject([
      {
        level: "personal",
        repoId: null,
        name: "ready-tickets",
        description: "Finds the tickets.",
        fields: [{ name: "url" }],
        saysWhoActed: true,
        secrets: [{ name: "TICKET_KEY", found: "missing", ready: false }],
        trust: "new",
        problem: null,
      },
    ]);
    await app.get(AutomationService).recovered();
    const { automation } = await client.automation.create({
      ...form({ client: "acme" }),
      starts: {
        kind: "tool",
        tool: { level: "personal", name: "ready-tickets" },
        values: {},
        whose: { kind: "everyone" },
        fills: { inputs: {}, launchText: null },
        everyMinutes: 1,
      },
    });
    const id = automation?.automation.id ?? "";
    const { automation: looked } = await client.automation.look({ id });
    expect(looked).toMatchObject({
      automation: {
        reading: {
          stop: { reason: "tool-untrusted" },
          failure: null,
          nextLookAt: null,
          queued: 0,
          asked: 0,
        },
      },
      askedEvents: [],
    });
    expect(
      await client.automation.answerBurst({
        id,
        burstAt: new Date().toISOString(),
        start: { kind: "all" },
      }),
    ).toMatchObject({ outcome: "gone", queued: 0 });

    const ref = {
      level: "personal",
      repoId: null,
      name: "ready-tickets",
    } as const;
    expect(
      await client.automation.trustTool({ ...ref, fingerprint: "another" }),
    ).toMatchObject({ outcome: "changed", tool: { trust: "new" } });
    expect(
      await client.automation.trustTool({
        level: "project",
        repoId,
        name: ref.name,
        fingerprint: tools[0]?.fingerprint ?? "",
      }),
    ).toEqual({ outcome: "not-personal", tool: null });
    expect(
      await client.automation.trustTool({
        ...ref,
        fingerprint: tools[0]?.fingerprint ?? "",
      }),
    ).toMatchObject({ outcome: "trusted", tool: { trust: "trusted" } });
    await vi.waitFor(async () => {
      const { automation: now } = await client.automation.get({ id });
      expect(now?.automation.reading?.stop?.reason).toBe("secret-missing");
    });
    const { automation: resumed } = await client.automation.resume({ id });
    expect(resumed?.automation.reading).not.toBeNull();
  });

  it("skips a held run, turns the automation off, and removes it", async () => {
    const id = await created();
    const { occurrence: run } = await client.automation.runNow({ id });
    await vi.waitFor(async () => {
      expect(await client.automation.skip({ id: run?.id ?? "" })).toMatchObject(
        { occurrence: { status: "skipped", skipReason: "by-you" } },
      );
    });

    expect(await client.automation.turn({ id, enabled: false })).toMatchObject({
      automation: { automation: { enabled: false, nextRunAt: null } },
    });
    expect(await client.automation.remove({ id })).toEqual({ id });
    expect(await client.automation.get({ id })).toEqual({
      automation: null,
    });
    await expect(client.automation.runNow({ id })).rejects.toMatchObject({
      code: "AUTOMATION.NOT_FOUND",
    });
  });

  it("previews a schedule, tells where a flow asks, and tells the page what changed", async () => {
    expect(
      (await client.automation.preview({ cron: "0 8 * * *" })).next,
    ).toHaveLength(3);
    expect(
      await client.automation.flowAsks({
        repoId,
        level: "project",
        name: "report",
      }),
    ).toEqual({ step: 2 });

    const id = await created();
    const changes = await client.automation.watchChanges();
    const next = changes.next();
    await vi.waitFor(async () => {
      await client.automation.runNow({ id });
      expect(await next).toMatchObject({ value: { automationId: id } });
    });
    await changes.return();
  });
});
