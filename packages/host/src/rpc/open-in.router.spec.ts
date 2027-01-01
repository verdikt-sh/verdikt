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
import {
  type FakeOpenIn,
  fakeOpenInOf,
} from "@repo/core/test-utils/open-in-testing";
import { fakeTaskCreationOf } from "@repo/core/test-utils/task-creation-testing";
import { CommandQuestionFeed } from "@repo/host/command/command-question-feed";
import { CommandWrites } from "@repo/host/command/command-writes";
import { HostModule } from "@repo/host/host.module";
import { hostRouter } from "@repo/host/rpc/host.router";
import { HostRpcServer } from "@repo/host/rpc/rpc.server";
import type { HostContract } from "@repo/sdk";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const SILENT_KEYCHAIN = {
  encrypt: () => Promise.resolve(null),
  decrypt: () => Promise.resolve(null),
};

let app: INestApplicationContext;
let channel: MessageChannel;
let client: ContractRouterClient<HostContract>;

function asError(value: unknown): ORPCError<string, unknown> {
  if (!(value instanceof ORPCError)) {
    throw new TypeError("expected an ORPCError");
  }
  return value;
}

beforeEach(async () => {
  app = await NestFactory.createApplicationContext(
    HostModule.forRoot({
      env: {
        VERDIKT_APP_VERSION: "9.9.9",
        VERDIKT_HOST_ADAPTERS: "fake",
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
  const link = new RPCLink({ port: channel.port1 });
  channel.port1.start();
  client = createORPCClient(link);
});

afterEach(async () => {
  channel.port1.close();
  await app.close();
});

describe("the Open in list", () => {
  const TMUX = {
    id: "8b0f6e8e-1d1a-4c51-9f6e-2b1d8a1f0c11",
    kind: "command" as const,
    name: "tmux window",
    command: "tmux new-window -c {path}",
  };

  it("lists Finder and Terminal, the apps the fake detects, while the user changed nothing", async () => {
    const { items, detected } = await client.openIn.list();

    expect(items.map((item) => item.name)).toEqual(["Finder", "Terminal"]);
    expect(detected).toBe(true);
  });

  it("saves a list, and lists it in its order afterwards", async () => {
    const { items } = await client.openIn.list();

    await expect(
      client.openIn.save({ items: [TMUX, ...items] }),
    ).resolves.toBeNull();

    await expect(client.openIn.list()).resolves.toEqual({
      items: [TMUX, ...items],
      detected: true,
    });
  });

  it("trims the name and the command of a custom command", async () => {
    await client.openIn.save({
      items: [{ ...TMUX, name: " tmux window ", command: " tmux -c {path} " }],
    });

    const { items } = await client.openIn.list();

    expect(items[0]).toEqual({ ...TMUX, command: "tmux -c {path}" });
  });

  it("refuses a custom command without a name, and keeps the list saved", async () => {
    await client.openIn.save({ items: [TMUX] });

    const [error] = await safe(
      client.openIn.save({ items: [{ ...TMUX, name: " " }] }),
    );

    expect(asError(error).code).toBe("BAD_REQUEST");
    await expect(client.openIn.list()).resolves.toEqual({
      items: [
        TMUX,
        expect.objectContaining({ name: "Finder" }),
        expect.objectContaining({ name: "Terminal" }),
      ],
      detected: true,
    });
  });

  it("refuses an app Verdikt does not know", async () => {
    const [error] = await safe(
      client.openIn.save({
        items: [
          { id: "sublime", kind: "editor", name: "Sublime", hidden: false },
        ],
      }),
    );

    expect(asError(error).code).toBe("GENERIC.ARGUMENT_INVALID");
  });
});

describe("opening a task or a file", () => {
  const ROOT = "/code/platform";
  const TASK_ID = "0190a3c2-7b1e-7c00-8000-000000000001";
  const WORKTREE = "/fake/home/Verdikt/worktrees/platform/fix-the-login";

  async function createReadyTask(): Promise<FakeOpenIn> {
    const tasks = fakeTaskCreationOf(app);
    tasks.git.addRepository({ root: ROOT, userName: "Ada Lovelace" });
    tasks.picker.answer(ROOT);
    const repo = await client.repo.add();
    await client.task.create({
      orgId: null,
      id: TASK_ID,
      prompt: "Fix the login",
      repoId: repo?.id ?? "",
      session: {
        id: "0190a3c2-7b1e-7c00-9000-000000000001",
        model: "opus",
        effort: "high",
        permissionMode: "own",
        fastMode: false,
      },
    });
    await vi.waitFor(async () => {
      await expect(
        app.get(WorktreeService).placeOf(TASK_ID),
      ).resolves.toMatchObject({ path: WORKTREE });
    });
    const fakes = fakeOpenInOf(app);
    fakes.folders.addFolder(WORKTREE);
    fakes.folders.addFile(`${WORKTREE}/notes.md`);
    return fakes;
  }

  it("opens a created task in an item of the list, and says where", async () => {
    const { launcher } = await createReadyTask();

    await expect(
      client.openIn.openTask({ taskId: TASK_ID, itemId: "terminal" }),
    ).resolves.toEqual({
      shown: "~/Verdikt/worktrees/platform/fix-the-login",
    });
    expect(launcher.plans.map((plan) => plan.args)).toEqual([
      ["-b", "com.apple.Terminal", WORKTREE],
    ]);
  });

  it("opens a file of a created task, and answers not found for one outside it", async () => {
    await createReadyTask();

    await expect(
      client.openIn.openFile({ taskId: TASK_ID, path: "notes.md", with: null }),
    ).resolves.toEqual({
      outcome: "opened",
      name: "Finder",
      shown: "~/Verdikt/worktrees/platform/fix-the-login/notes.md",
    });
    await expect(
      client.openIn.openFile({
        taskId: TASK_ID,
        path: "/etc/hosts",
        with: null,
      }),
    ).resolves.toEqual({ outcome: "not-found", name: null, shown: null });
  });

  it("says the worktree is not ready for a task that has none", async () => {
    const taskId = TASK_ID;

    const [opened] = await safe(
      client.openIn.openTask({ taskId, itemId: "finder" }),
    );
    const [file] = await safe(
      client.openIn.openFile({ taskId, path: "notes.md", with: null }),
    );

    expect(asError(opened).code).toBe("OPEN_IN.WORKTREE_NOT_READY");
    expect(asError(file).code).toBe("OPEN_IN.WORKTREE_NOT_READY");
  });

  it("refuses an item that is neither an app nor a saved command", async () => {
    await createReadyTask();

    const [error] = await safe(
      client.openIn.openTask({ taskId: TASK_ID, itemId: "sublime" }),
    );

    expect(asError(error).code).toBe("GENERIC.ARGUMENT_INVALID");
  });
});
