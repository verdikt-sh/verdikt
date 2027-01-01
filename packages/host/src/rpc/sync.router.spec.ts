import { mkdtemp, rename, rm, writeFile } from "node:fs/promises";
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
import { ToolService } from "@repo/core/modules/tool/tool.service";
import { CONNECTED_ORGANISATION_ID } from "@repo/core/test-utils/server-testing";
import { fakeTaskCreationOf } from "@repo/core/test-utils/task-creation-testing";
import { CommandQuestionFeed } from "@repo/host/command/command-question-feed";
import { CommandWrites } from "@repo/host/command/command-writes";
import { HostModule } from "@repo/host/host.module";
import { hostRouter } from "@repo/host/rpc/host.router";
import { HostRpcServer } from "@repo/host/rpc/rpc.server";
import type { HostContract, SyncStatus } from "@repo/sdk";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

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

const CONNECT = {
  server: "verdikt.northwind.dev",
  email: "alex@northwind.dev",
  password: "correct-horse",
};

const UPLOAD = {
  upload: {
    tasks: { sent: 3, total: 4 },
    documents: { sent: 1, total: 4 },
  },
};

const UPLOADING: SyncStatus = {
  state: "uploading",
  again: false,
  tasks: { sent: 3, total: 4 },
  documents: { sent: 1, total: 4 },
  percent: 50,
};

describe("the sync status over the host router", () => {
  let directory: string;
  let serverFile: string;
  let syncFile: string;
  let app: INestApplicationContext;
  let channel: MessageChannel;
  let client: ContractRouterClient<HostContract>;

  beforeEach(async () => {
    directory = await mkdtemp(join(tmpdir(), "verdikt-host-sync-"));
    serverFile = join(directory, "test-server.json");
    syncFile = join(directory, "test-sync.json");
    await server();
    await sync({ upload: null });
    app = await NestFactory.createApplicationContext(
      HostModule.forRoot({
        env: { VERDIKT_APP_VERSION: "0.1.0", VERDIKT_HOST_ADAPTERS: "fake" },
        run: null,
        cipher: SILENT_KEYCHAIN,
        testServerFile: serverFile,
        testSyncFile: syncFile,
      }),
      { logger: false },
    );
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
  });

  afterEach(async () => {
    channel.port1.close();
    await app.close();
    await rm(directory, { recursive: true, force: true });
  });

  async function server(changes: object = {}): Promise<void> {
    await writeFile(serverFile, JSON.stringify({ ...SERVER, ...changes }));
  }

  async function sync(script: object): Promise<void> {
    const draft = `${syncFile}.draft`;
    await writeFile(draft, JSON.stringify(script));
    await rename(draft, syncFile);
  }

  async function statusOnceIn(state: SyncStatus["state"]): Promise<SyncStatus> {
    return vi.waitFor(async () => {
      const { status } = await client.sync.status();
      if (status.state !== state) {
        throw new Error(`the status is still ${status.state}`);
      }
      return status;
    });
  }

  it("answers solo before any server, then synced once connected", async () => {
    await expect(client.sync.status()).resolves.toEqual({
      orgId: null,
      status: { state: "solo" },
      unsent: { count: 0, waiting: 0, version: 0, trouble: false },
      unsentElsewhere: [],
      live: true,
      restored: null,
      pulled: 0,
      next: expect.any(Number),
    });

    await client.server.connect(CONNECT);

    await expect(statusOnceIn("synced")).resolves.toEqual({ state: "synced" });
  });

  it("answers the scripted first upload, then offline with the changes that wait once the server is gone", async () => {
    await client.server.connect(CONNECT);
    await statusOnceIn("synced");
    await sync(UPLOAD);

    await client.server.check({ orgId: CONNECTED_ORGANISATION_ID });
    await expect(statusOnceIn("uploading")).resolves.toEqual(UPLOADING);

    await sync({ upload: null, waiting: 2, lastSyncedAt: null });
    await server({ answers: "unreachable" });
    await client.server.check({ orgId: CONNECTED_ORGANISATION_ID });

    await expect(statusOnceIn("offline")).resolves.toEqual({
      state: "offline",
      waiting: 2,
      lastSyncedAt: null,
    });
  });

  it("streams the status at once, and from a reopened cursor only what changed after it", async () => {
    const first = await client.sync.watchStatus({ after: 0 });
    const shown = await first.next();
    expect(shown).toEqual({
      done: false,
      value: {
        orgId: null,
        status: { state: "solo" },
        unsent: { count: 0, waiting: 0, version: 0, trouble: false },
        unsentElsewhere: [],
        live: true,
        restored: null,
        pulled: 0,
        next: expect.any(Number),
      },
    });
    await first.return(undefined);
    const after = shown.done === true ? 0 : shown.value.next;

    const reopened = await client.sync.watchStatus({ after });
    const next = reopened.next();
    await client.server.connect(CONNECT);

    await expect(next).resolves.toEqual({
      done: false,
      value: {
        orgId: CONNECTED_ORGANISATION_ID,
        status: { state: "synced" },
        unsent: { count: 0, waiting: 0, version: 0, trouble: false },
        unsentElsewhere: [],
        live: true,
        restored: null,
        pulled: 0,
        next: expect.any(Number),
      },
    });
    await reopened.return(undefined);
  });

  it("goes back to solo on Disconnect, answers it and streams it, even with the server gone", async () => {
    await client.server.connect(CONNECT);
    await statusOnceIn("synced");
    const stream = await client.sync.watchStatus({ after: 0 });
    await expect(stream.next()).resolves.toMatchObject({
      value: { status: { state: "synced" } },
    });
    const next = stream.next();
    await server({ answers: "unreachable" });

    await expect(
      client.sync.disconnect({ orgId: CONNECTED_ORGANISATION_ID }),
    ).resolves.toBeNull();

    await expect(next).resolves.toMatchObject({
      done: false,
      value: { status: { state: "solo" } },
    });
    await expect(client.sync.status()).resolves.toMatchObject({
      status: { state: "solo" },
    });
    await expect(client.server.get()).resolves.toEqual({
      connections: [],
      shown: null,
    });
    await stream.return(undefined);
  });

  it("answers a wake in solo and once connected, and stays synced after it", async () => {
    await expect(client.sync.wake({ orgId: null })).resolves.toBeNull();
    await client.server.connect(CONNECT);
    await statusOnceIn("synced");

    await expect(client.sync.wake({ orgId: null })).resolves.toBeNull();

    await expect(statusOnceIn("synced")).resolves.toEqual({ state: "synced" });
  });

  it("lists what is not sent, beside a status that stays synced", async () => {
    await client.server.connect(CONNECT);
    await statusOnceIn("synced");
    await sync({
      upload: null,
      unsent: [
        {
          id: "unsent-1",
          kind: "comment",
          rowId: "comment-1",
          title: "Why?",
          reason: "not-owner",
          since: "2026-11-14T10:00:00.000Z",
          retries: false,
          copies: true,
        },
      ],
    });
    const orgId = CONNECTED_ORGANISATION_ID;

    await vi.waitFor(async () => {
      await expect(client.sync.status()).resolves.toMatchObject({
        orgId: CONNECTED_ORGANISATION_ID,
        status: { state: "synced" },
        unsent: { count: 1, trouble: false },
      });
    });
    await expect(client.sync.listUnsent({ orgId })).resolves.toEqual({
      items: [
        {
          id: "unsent-1",
          kind: "comment",
          rowId: "comment-1",
          taskId: null,
          taskTitle: null,
          title: "Why?",
          path: null,
          threadId: null,
          deleted: false,
          reason: "not-owner",
          since: "2026-11-14T10:00:00.000Z",
          nextAttemptAt: null,
          retries: false,
          retryable: true,
          copies: true,
          inside: 0,
          tooLarge: null,
        },
      ],
    });
  });

  it("answers no text for a write it does not hold, and a retry of all of them", async () => {
    await client.server.connect(CONNECT);
    await statusOnceIn("synced");
    const orgId = CONNECTED_ORGANISATION_ID;

    await expect(
      client.sync.unsentText({ orgId, id: "gone" }),
    ).resolves.toEqual({ text: null });
    await expect(
      client.sync.retryUnsent({ orgId, ids: null }),
    ).resolves.toBeNull();
    await expect(
      client.sync.dismissUnsent({ orgId, id: "gone" }),
    ).resolves.toBeNull();
  });

  it("ends the host's stream as soon as the page leaves it", async () => {
    const watch = vi.spyOn(app.get(SyncService), "watchStatus");
    const controller = new AbortController();
    const stream = await client.sync.watchStatus(
      { after: 0 },
      { signal: controller.signal },
    );
    await stream.next();
    const hosted = watch.mock.results[0]?.value as AsyncGenerator;

    controller.abort();

    await vi.waitFor(() => {
      expect(watch.mock.calls[0]?.[1]?.signal?.aborted).toBe(true);
    });
    await expect(hosted.next()).resolves.toEqual({
      done: true,
      value: undefined,
    });
  });

  it("ends the host's stream of refusals as soon as the page leaves it", async () => {
    const watch = vi.spyOn(app.get(SyncService), "watchRefusalNotices");
    const controller = new AbortController();
    const stream = await client.sync.watchRefusalNotices(undefined, {
      signal: controller.signal,
    });
    const next = stream.next().catch(() => null);
    await vi.waitFor(() => {
      expect(watch).toHaveBeenCalledOnce();
    });
    const hosted = watch.mock.results[0]?.value as AsyncGenerator;

    controller.abort();

    await vi.waitFor(() => {
      expect(watch.mock.calls[0]?.[0]?.signal?.aborted).toBe(true);
    });
    await next;
    await expect(hosted.next()).resolves.toEqual({
      done: true,
      value: undefined,
    });
  });

  it("announces the tasks, documents and comments that would go to the server", async () => {
    app.get(SystemService).markReady();
    const fakes = fakeTaskCreationOf(app);
    fakes.git.addRepository({ root: "/code/platform", userName: "Ada" });
    fakes.picker.answer("/code/platform");
    const repo = await client.repo.add();
    for (const [index, prompt] of [
      "Fix the login",
      "Ship the export",
    ].entries()) {
      await client.task.create({
        orgId: null,
        id: `0190a3c2-7b1e-7c00-8000-00000000000${index + 1}`,
        prompt,
        repoId: repo?.id ?? "",
        session: {
          id: `0190a3c2-7b1e-7c00-9000-00000000000${index + 1}`,
          model: "opus",
          effort: "high",
          permissionMode: "own",
          fastMode: false,
        },
      });
    }
    fakes.disk.writeFile({
      path: "/fake/home/Verdikt/worktrees/platform/fix-the-login/.verdikt/tasks/fix-the-login/plan.md",
      content: "# Plan",
    });
    await client.comment.createThread({
      id: "0190a3c2-7b1e-7c00-8000-0000000000b1",
      taskId: "0190a3c2-7b1e-7c00-8000-000000000001",
      path: ".verdikt/tasks/fix-the-login/plan.md",
      anchor: { unit: "block", exact: "Plan", prefix: null, suffix: null },
      comment: { id: "0190a3c2-7b1e-7c00-8000-0000000000b2", body: "Why?" },
    });

    await expect(client.sync.announcement()).resolves.toEqual({
      tasks: 2,
      documents: 3,
      comments: 1,
    });
  });
});
