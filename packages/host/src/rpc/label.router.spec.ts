import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { MessageChannel } from "node:worker_threads";

import type { INestApplicationContext } from "@nestjs/common";
import { NestFactory } from "@nestjs/core";
import { CommandBus, QueryBus } from "@nestjs/cqrs";
import { createORPCClient, ORPCError, safe } from "@orpc/client";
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
import { WorktreeService } from "@repo/core/modules/worktree/worktree.service";
import { CONNECTED_ORGANISATION_ID } from "@repo/core/test-utils/server-testing";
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

describe("the labels of the tasks over the host router", () => {
  let directory: string;
  let app: INestApplicationContext;
  let channel: MessageChannel;
  let client: ContractRouterClient<HostContract>;

  beforeEach(async () => {
    directory = await mkdtemp(join(tmpdir(), "verdikt-host-label-"));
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

  it("keeps the labels set on a task, lists them by task and by use, and follows its move", async () => {
    await personalTask();
    await expect(client.label.tasks({ orgId: null })).resolves.toEqual({
      tasks: [
        { taskId: TASK, editable: true, nameable: true, labels: [], found: [] },
      ],
    });
    await expect(
      client.label.dismissFound({ taskId: TASK, key: "client" }),
    ).resolves.toBeNull();

    await expect(
      client.label.set({
        taskId: TASK,
        set: [
          { key: "Client", value: " Acme " },
          { key: "internal", value: null },
        ],
        remove: [],
      }),
    ).resolves.toBeNull();
    await client.label.set({ taskId: TASK, set: [], remove: ["internal"] });

    const labels = [{ key: "client", value: "Acme", origin: "hand", by: null }];
    await expect(client.label.tasks({ orgId: null })).resolves.toEqual({
      tasks: [
        { taskId: TASK, editable: true, nameable: true, labels, found: [] },
      ],
    });
    await client.task.moveToOrganisation({
      taskId: TASK,
      orgId: CONNECTED_ORGANISATION_ID,
    });
    await vi.waitFor(async () => {
      await expect(
        client.label.used({ orgId: CONNECTED_ORGANISATION_ID }),
      ).resolves.toEqual({
        labels: [{ label: { key: "client", value: "Acme" }, tasks: 1 }],
        renamed: [],
      });
    });
    await expect(client.label.used({ orgId: null })).resolves.toEqual({
      labels: [],
      renamed: [],
    });
  });

  it("renames a label for everyone, hides it, and gives it back when undone", async () => {
    await personalTask();
    const acme = { key: "client", value: "Acme" };
    await client.label.set({ taskId: TASK, set: [acme], remove: [] });
    const used = async () =>
      (await client.label.used({ orgId: null })).labels.map(
        ({ label }) => label.value,
      );

    const renamed = await client.label.rename({
      orgId: null,
      from: acme,
      to: { key: "client", value: "Acme Corp" },
    });

    const corp = { key: "client", value: "Acme Corp" };
    expect(renamed).toMatchObject({ tasks: 1, to: corp, merged: false });
    await expect(client.label.used({ orgId: null })).resolves.toEqual({
      labels: [{ label: corp, tasks: 1 }],
      renamed: [{ label: acme, now: corp }],
    });
    const hidden = await client.label.hide({
      orgId: null,
      label: { key: "client", value: "Acme Corp" },
    });
    expect(hidden.tasks).toBe(1);
    await expect(used()).resolves.toEqual([]);
    await client.label.undoNames({ orgId: null, undo: hidden.undo });
    await client.label.undoNames({ orgId: null, undo: renamed.undo });
    await expect(used()).resolves.toEqual(["Acme"]);
  });

  it("says why a label is refused by its code", async () => {
    await personalTask();

    const { error } = await safe(
      client.label.set({
        taskId: TASK,
        set: [{ key: "verdikt.cost", value: "1" }],
        remove: [],
      }),
    );

    expect(error).toBeInstanceOf(ORPCError);
    expect(error).toMatchObject({ code: "LABEL.REFUSED" });
  });

  it("tells who watches of a change", async () => {
    await personalTask();
    const stop = new AbortController();
    const changes = await client.label.watchChanges(undefined, {
      signal: stop.signal,
    });
    await expect(changes.next()).resolves.toMatchObject({
      value: { revision: 0 },
    });

    await client.label.set({
      taskId: TASK,
      set: [{ key: "internal", value: null }],
      remove: [],
    });

    await expect(changes.next()).resolves.toMatchObject({
      value: { revision: 1 },
    });
    stop.abort();
  });
});
