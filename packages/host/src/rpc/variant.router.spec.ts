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
import { ToolService } from "@repo/core/modules/tool/tool.service";
import { ChooseVersionCommand } from "@repo/core/modules/variant/commands/choose-version/choose-version.command";
import { PutBackMergeCommand } from "@repo/core/modules/variant/commands/put-back-merge/put-back-merge.command";
import { GetLeftConflictQuery } from "@repo/core/modules/variant/queries/get-left-conflict/get-left-conflict.query";
import { GetVariantFileDiffQuery } from "@repo/core/modules/variant/queries/get-variant-file-diff/get-variant-file-diff.query";
import { GetVariantStepQuery } from "@repo/core/modules/variant/queries/get-variant-step/get-variant-step.query";
import { CommandQuestionFeed } from "@repo/host/command/command-question-feed";
import { CommandWrites } from "@repo/host/command/command-writes";
import { HostModule } from "@repo/host/host.module";
import { hostRouter } from "@repo/host/rpc/host.router";
import { HostRpcServer } from "@repo/host/rpc/rpc.server";
import type { HostContract } from "@repo/sdk";
import { variantDirOf, variantStepDirOf } from "@repo/sdk/variant-path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const SILENT_KEYCHAIN = {
  encrypt: () => Promise.resolve(null),
  decrypt: () => Promise.resolve(null),
};

const TASK = "0190a3c2-7b1e-7c00-8000-000000000001";
const CAREFUL = { key: "r1", folder: "try", slug: "careful" };
const DIR = variantDirOf(CAREFUL);
const STEP = variantStepDirOf(CAREFUL);

const DIFF = {
  added: 1,
  removed: 1,
  lines: [
    { change: "removed" as const, before: 1, after: null, text: "old" },
    { change: "added" as const, before: null, after: 1, text: "new" },
  ],
};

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

describe("the variants", () => {
  it("answers what each variant of a step changed, its files lettered A, M or D, and the documents written since", async () => {
    const plan = {
      name: "plan.md",
      path: `${DIR}/plan.md`,
      bytes: 12,
      at: "2026-12-20T10:00:00.000Z",
    };
    const report = { ...plan, name: "report.html", path: "report.html" };
    const execute = vi.spyOn(app.get(QueryBus), "execute").mockResolvedValue({
      fromStart: true,
      variants: [
        {
          slug: "careful",
          added: 3,
          removed: 1,
          files: [
            { path: "a.ts", change: "added", added: 2, removed: 0 },
            { path: "b.ts", change: "modified", added: 1, removed: 0 },
            { path: "c.png", change: "deleted", added: null, removed: null },
          ],
          artifacts: [plan],
        },
      ],
      documents: [report],
    });

    await expect(
      client.variant.step({ taskId: TASK, step: STEP }),
    ).resolves.toEqual({
      fromStart: true,
      variants: [
        {
          slug: "careful",
          added: 3,
          removed: 1,
          files: [
            { path: "a.ts", change: "A", added: 2, removed: 0 },
            { path: "b.ts", change: "M", added: 1, removed: 0 },
            { path: "c.png", change: "D", added: null, removed: null },
          ],
          artifacts: [plan],
        },
      ],
      documents: [report],
    });
    expect(execute).toHaveBeenCalledExactlyOnceWith(
      new GetVariantStepQuery({
        taskId: TASK,
        step: { key: "r1", folder: "try" },
      }),
    );
  });

  it("reads the variant folders core writes, and hands core no path outside them", async () => {
    const execute = vi
      .spyOn(app.get(QueryBus), "execute")
      .mockResolvedValue(null);

    await client.variant.step({ taskId: TASK, step: `${STEP}/../../../..` });
    await client.variant.fileDiff({
      taskId: TASK,
      dir: `${DIR}/`,
      path: "a.ts",
    });
    await client.variant.fileDiff({
      taskId: TASK,
      dir: `${DIR}/../../../..`,
      path: "a.ts",
    });

    expect(execute.mock.calls.map(([query]) => query)).toEqual([
      new GetVariantStepQuery({ taskId: TASK, step: null }),
      new GetVariantFileDiffQuery({ taskId: TASK, dir: CAREFUL, path: "a.ts" }),
      new GetVariantFileDiffQuery({ taskId: TASK, dir: null, path: "a.ts" }),
    ]);
  });

  it("answers nothing for a task without a worktree", async () => {
    await expect(
      client.variant.step({ taskId: TASK, step: STEP }),
    ).resolves.toBeNull();
    await expect(
      client.variant.fileDiff({ taskId: TASK, dir: DIR, path: "a.ts" }),
    ).resolves.toBeNull();
  });

  it("answers the line diff of a file", async () => {
    vi.spyOn(app.get(QueryBus), "execute").mockResolvedValue(DIFF);

    await expect(
      client.variant.fileDiff({ taskId: TASK, dir: DIR, path: "a.ts" }),
    ).resolves.toEqual(DIFF);
  });
});

describe("the conflict a merge left in a task", () => {
  it("answers the files that still hold it, or nothing", async () => {
    await expect(
      client.variant.leftConflict({ taskId: TASK }),
    ).resolves.toBeNull();
    const execute = vi
      .spyOn(app.get(QueryBus), "execute")
      .mockResolvedValue({ files: ["prix.ts"], restorable: true });

    await expect(
      client.variant.leftConflict({ taskId: TASK }),
    ).resolves.toEqual({ files: ["prix.ts"], restorable: true });
    expect(execute).toHaveBeenCalledExactlyOnceWith(
      new GetLeftConflictQuery({ taskId: TASK }),
    );
  });

  it.each([
    { outcome: "put-back", kept: { paths: ["prix.ts"], commit: "c1" } },
    { outcome: "put-back", kept: null },
    { outcome: "playing", kept: null },
    { outcome: "failed", kept: null },
  ])("answers what became of the files: %o", async (answer) => {
    const execute = vi
      .spyOn(app.get(CommandBus), "execute")
      .mockResolvedValue(answer);

    await expect(
      client.variant.putBackMerge({ taskId: TASK }),
    ).resolves.toEqual(answer);
    expect(execute).toHaveBeenCalledExactlyOnceWith(
      new PutBackMergeCommand({ taskId: TASK }),
    );
  });

  it.each(["chosen", "edited", "refused", "failed"] as const)(
    "answers what became of a version chosen for a file: %s",
    async (outcome) => {
      const execute = vi
        .spyOn(app.get(CommandBus), "execute")
        .mockResolvedValue(outcome);
      const asked = {
        runId: "r1",
        seq: 4,
        lane: "design",
        path: "logo.svg",
        version: "lane",
      } as const;

      await expect(client.variant.chooseVersion(asked)).resolves.toEqual({
        outcome,
      });
      expect(execute).toHaveBeenCalledExactlyOnceWith(
        new ChooseVersionCommand(asked),
      );
    },
  );

  it("refuses a version nobody offers, and one of a run that does not exist", async () => {
    const asked = { runId: "r1", seq: 4, lane: "design", path: "logo.svg" };

    await expect(
      client.variant.chooseVersion({ ...asked, version: "lane" }),
    ).resolves.toEqual({ outcome: "refused" });
    await expect(
      client.variant.chooseVersion({ ...asked, version: "both" as "lane" }),
    ).rejects.toThrow("Input validation failed");
  });
});
