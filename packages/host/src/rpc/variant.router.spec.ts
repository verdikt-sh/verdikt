import { MessageChannel } from "node:worker_threads";

import type { INestApplicationContext } from "@nestjs/common";
import { NestFactory } from "@nestjs/core";
import { CommandBus, QueryBus } from "@nestjs/cqrs";
import { createORPCClient } from "@orpc/client";
import { RPCLink } from "@orpc/client/message-port";
import type { ContractRouterClient } from "@orpc/contract";
import { ArchiveService } from "@repo/core/modules/archive/archive.service";
import { DocumentService } from "@repo/core/modules/document/document.service";
import { FlowService } from "@repo/core/modules/flow/flow.service";
import { InsightsService } from "@repo/core/modules/insights/insights.service";
import { ProblemReportService } from "@repo/core/modules/problem-report/problem-report.service";
import { ScriptService } from "@repo/core/modules/script/script.service";
import { SessionService } from "@repo/core/modules/session/session.service";
import { SyncService } from "@repo/core/modules/sync/sync.service";
import { SystemService } from "@repo/core/modules/system/system.service";
import { TeamService } from "@repo/core/modules/team/team.service";
import { ChooseVersionCommand } from "@repo/core/modules/variant/commands/choose-version/choose-version.command";
import { PutBackMergeCommand } from "@repo/core/modules/variant/commands/put-back-merge/put-back-merge.command";
import { GetLeftConflictQuery } from "@repo/core/modules/variant/queries/get-left-conflict/get-left-conflict.query";
import { GetVariantChangesQuery } from "@repo/core/modules/variant/queries/get-variant-changes/get-variant-changes.query";
import { GetVariantCompareQuery } from "@repo/core/modules/variant/queries/get-variant-compare/get-variant-compare.query";
import { HostModule } from "@repo/host/host.module";
import { hostRouter } from "@repo/host/rpc/host.router";
import { HostRpcServer } from "@repo/host/rpc/rpc.server";
import type { HostContract } from "@repo/sdk";
import { variantDirOf } from "@repo/sdk/variant-path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const SILENT_KEYCHAIN = {
  encrypt: () => Promise.resolve(null),
  decrypt: () => Promise.resolve(null),
};

const TASK = "0190a3c2-7b1e-7c00-8000-000000000001";
const CAREFUL = { key: "r1", folder: "try", slug: "careful" };
const DIR = variantDirOf(CAREFUL);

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
    documents: app.get(DocumentService),
    archives: app.get(ArchiveService),
    sync: app.get(SyncService),
    insights: app.get(InsightsService),
    team: app.get(TeamService),
    flows: app.get(FlowService),
    problemReports: app.get(ProblemReportService),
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
  it("answers what a variant changed, its files lettered A, M or D", async () => {
    const execute = vi.spyOn(app.get(QueryBus), "execute").mockResolvedValue({
      added: 3,
      removed: 1,
      files: [
        { path: "a.ts", change: "added", added: 2, removed: 0 },
        { path: "b.ts", change: "modified", added: 1, removed: 0 },
        { path: "c.png", change: "deleted", added: null, removed: null },
      ],
      artifacts: [
        {
          name: "plan.md",
          path: `${DIR}/plan.md`,
          bytes: 12,
          at: "2026-12-20T10:00:00.000Z",
        },
      ],
    });

    await expect(
      client.variant.changes({ taskId: TASK, dir: DIR }),
    ).resolves.toEqual({
      added: 3,
      removed: 1,
      files: [
        { path: "a.ts", change: "A", added: 2, removed: 0 },
        { path: "b.ts", change: "M", added: 1, removed: 0 },
        { path: "c.png", change: "D", added: null, removed: null },
      ],
      artifacts: [
        {
          name: "plan.md",
          path: `${DIR}/plan.md`,
          bytes: 12,
          at: "2026-12-20T10:00:00.000Z",
        },
      ],
    });
    expect(execute).toHaveBeenCalledExactlyOnceWith(
      new GetVariantChangesQuery({ taskId: TASK, dir: CAREFUL }),
    );
  });

  it("reads the variant folders core writes, and hands core no path outside them", async () => {
    const execute = vi
      .spyOn(app.get(QueryBus), "execute")
      .mockResolvedValue(null);

    await client.variant.changes({ taskId: TASK, dir: `${DIR}/` });
    await client.variant.changes({ taskId: TASK, dir: `${DIR}/../../../..` });
    await client.variant.compare({
      taskId: TASK,
      left: `${DIR}/documents/plan.md`,
      right: `${DIR}/../../../../../state.json`,
    });

    expect(execute.mock.calls.map(([query]) => query)).toEqual([
      new GetVariantChangesQuery({ taskId: TASK, dir: CAREFUL }),
      new GetVariantChangesQuery({ taskId: TASK, dir: null }),
      new GetVariantCompareQuery({
        taskId: TASK,
        left: { ...CAREFUL, file: "documents/plan.md" },
        right: null,
      }),
    ]);
  });

  it("answers no variant for a task without a worktree", async () => {
    await expect(
      client.variant.changes({ taskId: TASK, dir: DIR }),
    ).resolves.toBeNull();
    await expect(
      client.variant.fileDiff({ taskId: TASK, dir: DIR, path: "a.ts" }),
    ).resolves.toBeNull();
    await expect(
      client.variant.compare({
        taskId: TASK,
        left: `${DIR}/plan.md`,
        right: ".verdikt/runs/r1/try/terse/plan.md",
      }),
    ).resolves.toBeNull();
  });

  it("answers the line diff of a file, and the comparison of two artifacts", async () => {
    vi.spyOn(app.get(QueryBus), "execute").mockResolvedValue(DIFF);

    await expect(
      client.variant.fileDiff({ taskId: TASK, dir: DIR, path: "a.ts" }),
    ).resolves.toEqual(DIFF);
    await expect(
      client.variant.compare({
        taskId: TASK,
        left: `${DIR}/plan.md`,
        right: ".verdikt/runs/r1/try/terse/plan.md",
      }),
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
