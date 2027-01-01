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
import { pullTheirComments } from "@repo/core/test-utils/comment-testing";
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

describe("a task moved between Personal and an organisation over the host router", () => {
  let directory: string;
  let app: INestApplicationContext;
  let channel: MessageChannel;
  let client: ContractRouterClient<HostContract>;

  beforeEach(async () => {
    directory = await mkdtemp(join(tmpdir(), "verdikt-host-move-"));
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

  async function personalTask(): Promise<string> {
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
    return vi.waitFor(async () => {
      const place = await app.get(WorktreeService).placeOf(TASK);
      if (place === null) {
        throw new Error("the worktree is not ready");
      }
      return place.path;
    });
  }

  async function spaceOfTask(): Promise<string | null | undefined> {
    return (await client.task.list()).tasks.find(({ id }) => id === TASK)
      ?.orgId;
  }

  it("moves a task to an organisation, says whether other members commented on it, and returns it to Personal", async () => {
    await personalTask();
    await expect(
      client.task.moveToOrganisation({
        taskId: TASK,
        orgId: CONNECTED_ORGANISATION_ID,
      }),
    ).resolves.toBeNull();
    await expect(spaceOfTask()).resolves.toBe(CONNECTED_ORGANISATION_ID);
    await expect(
      client.task.moveToPersonalFacts({ taskId: TASK }),
    ).resolves.toEqual({ membersCommented: false });
    await pullTheirComments(app, {
      orgId: CONNECTED_ORGANISATION_ID,
      owner: "alex",
      threads: [
        { threadId: "0190a3c2-7b1e-7c00-8000-0000000000e1", taskId: TASK },
      ],
      comments: [
        {
          id: "0190a3c2-7b1e-7c00-8000-0000000000e2",
          threadId: "0190a3c2-7b1e-7c00-8000-0000000000e1",
        },
      ],
    });
    await expect(
      client.task.moveToPersonalFacts({ taskId: TASK }),
    ).resolves.toEqual({ membersCommented: true });

    await expect(
      client.task.moveToPersonal({ taskId: TASK }),
    ).resolves.toBeNull();

    await expect(spaceOfTask()).resolves.toBeNull();
    await expect(
      client.task.moveToPersonalFacts({ taskId: TASK }),
    ).resolves.toEqual({ membersCommented: false });
  });

  it("sends TASK.FOLDER_MISSING and leaves the task in its organisation when its folder is gone with documents shared", async () => {
    const path = await personalTask();
    await client.task.moveToOrganisation({
      taskId: TASK,
      orgId: CONNECTED_ORGANISATION_ID,
    });
    const { git, disk } = fakeTaskCreationOf(app);
    disk.dropFolder(path);
    git.dropFolder(path);

    const { error } = await safe(client.task.moveToPersonal({ taskId: TASK }));

    expect(error).toBeInstanceOf(ORPCError);
    expect(error).toMatchObject({ code: "TASK.FOLDER_MISSING" });
    await expect(spaceOfTask()).resolves.toBe(CONNECTED_ORGANISATION_ID);
  });
});
