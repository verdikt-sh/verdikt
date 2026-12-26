import { MessageChannel } from "node:worker_threads";

import type { INestApplicationContext } from "@nestjs/common";
import { NestFactory } from "@nestjs/core";
import { CommandBus, QueryBus } from "@nestjs/cqrs";
import { createORPCClient } from "@orpc/client";
import { RPCLink } from "@orpc/client/message-port";
import type { ContractRouterClient } from "@orpc/contract";
import { ArchiveService } from "@repo/core/modules/archive/archive.service";
import { ReadPutBackCommand } from "@repo/core/modules/checkpoint/commands/read-put-back/read-put-back.command";
import { GetPutBackQuery } from "@repo/core/modules/checkpoint/queries/get-put-back/get-put-back.query";
import { DocumentService } from "@repo/core/modules/document/document.service";
import { FlowService } from "@repo/core/modules/flow/flow.service";
import { GetRunCodeFileQuery } from "@repo/core/modules/flow/queries/get-run-code-file/get-run-code-file.query";
import { GetRunCodeQuery } from "@repo/core/modules/flow/queries/get-run-code/get-run-code.query";
import { InsightsService } from "@repo/core/modules/insights/insights.service";
import { ProblemReportService } from "@repo/core/modules/problem-report/problem-report.service";
import { ScriptService } from "@repo/core/modules/script/script.service";
import { SessionService } from "@repo/core/modules/session/session.service";
import { SyncService } from "@repo/core/modules/sync/sync.service";
import { SystemService } from "@repo/core/modules/system/system.service";
import { TeamService } from "@repo/core/modules/team/team.service";
import { HostModule } from "@repo/host/host.module";
import { hostRouter } from "@repo/host/rpc/host.router";
import { HostRpcServer } from "@repo/host/rpc/rpc.server";
import type { HostContract } from "@repo/sdk";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const SILENT_KEYCHAIN = {
  encrypt: () => Promise.resolve(null),
  decrypt: () => Promise.resolve(null),
};

const TASK = "0190a3c2-7b1e-7c00-8000-000000000001";
const FROM = "a".repeat(40);
const TO = "b".repeat(40);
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

describe("the files of a worktree put back at launch", () => {
  it("answers whether they were, for one task", async () => {
    await expect(client.checkpoint.putBack({ taskId: TASK })).resolves.toEqual({
      putBack: false,
    });
    const execute = vi
      .spyOn(app.get(QueryBus), "execute")
      .mockResolvedValue(true);

    await expect(client.checkpoint.putBack({ taskId: TASK })).resolves.toEqual({
      putBack: true,
    });
    expect(execute).toHaveBeenCalledExactlyOnceWith(
      new GetPutBackQuery({ taskId: TASK }),
    );
  });

  it("tells it was seen", async () => {
    const execute = vi.spyOn(app.get(CommandBus), "execute");

    await expect(
      client.checkpoint.putBackSeen({ taskId: TASK }),
    ).resolves.toEqual({ seen: true });
    expect(execute).toHaveBeenCalledExactlyOnceWith(
      new ReadPutBackCommand({ taskId: TASK }),
    );
  });
});

describe("the code of the runs of a task", () => {
  it("answers nothing for a task without a worktree", async () => {
    await expect(
      client.checkpoint.runCodes({ taskId: TASK }),
    ).resolves.toBeNull();
    await expect(
      client.checkpoint.runCodeCounts({ taskId: TASK }),
    ).resolves.toEqual({
      runs: [],
    });
    await expect(
      client.checkpoint.runCode({
        taskId: TASK,
        runId: "run-1",
        against: null,
      }),
    ).resolves.toBeNull();
    await expect(
      client.checkpoint.runCodeFile({
        taskId: TASK,
        from: FROM,
        to: TO,
        path: "a",
      }),
    ).resolves.toBeNull();
  });

  it("answers the files of a run, lettered A, M or D, and its documents", async () => {
    const report = { name: "report.md", path: "t/report.md", onDisk: null };
    const execute = vi.spyOn(app.get(QueryBus), "execute").mockResolvedValue({
      from: FROM,
      to: TO,
      files: [
        {
          path: "a.ts",
          change: "deleted",
          added: 0,
          removed: 2,
          committed: false,
        },
      ],
      documents: [report],
    });
    const asked = { taskId: TASK, runId: "run-2", against: "run-1" };

    await expect(client.checkpoint.runCode(asked)).resolves.toEqual({
      from: FROM,
      to: TO,
      files: [
        { path: "a.ts", change: "D", added: 0, removed: 2, committed: false },
      ],
      documents: [report],
    });
    expect(execute).toHaveBeenCalledExactlyOnceWith(new GetRunCodeQuery(asked));
  });

  it("reads a file between two commits only, never at a name git would resolve", async () => {
    const execute = vi
      .spyOn(app.get(QueryBus), "execute")
      .mockResolvedValue({ kind: "large", diff: null });
    const asked = { taskId: TASK, from: FROM, to: TO, path: "a.ts" };

    await expect(client.checkpoint.runCodeFile(asked)).resolves.toEqual({
      kind: "large",
      diff: null,
    });
    await expect(
      client.checkpoint.runCodeFile({ ...asked, to: "--output=x" }),
    ).rejects.toThrow("Input validation failed");
    expect(execute).toHaveBeenCalledExactlyOnceWith(
      new GetRunCodeFileQuery(asked),
    );
  });
});
