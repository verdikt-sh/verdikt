import { createHash, randomUUID } from "node:crypto";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { MessageChannel } from "node:worker_threads";

import type { INestApplicationContext } from "@nestjs/common";
import { NestFactory } from "@nestjs/core";
import { CommandBus, QueryBus } from "@nestjs/cqrs";
import { createORPCClient } from "@orpc/client";
import { RPCLink } from "@orpc/client/message-port";
import type { ContractRouterClient } from "@orpc/contract";
import { EXCEPTION_CODES as CORE_EXCEPTION_CODES } from "@repo/core/libs/exceptions/exception.codes";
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
import { ServerService } from "@repo/core/modules/server/server.service";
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
import type { BoardChange, HostContract } from "@repo/sdk";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const SILENT_KEYCHAIN = {
  encrypt: () => Promise.resolve(null),
  decrypt: () => Promise.resolve(null),
};

const EMAIL = "alex@northwind.dev";
const GRACE = "0190a3c2-7b1e-7c00-8000-0000000000e2";
const ORG = "0193f5a0-7c1e-7a00-8000-000000000001";
const NOTHING_AWAY = {
  awayBytes: 0,
  isLoading: false,
  keptUntil: null,
  isPinned: false,
};

const THEIR_TASK = "0193f5a0-7c1e-7a00-8000-000000000011";
const THEIR_DOCUMENT = "0193f5a0-7c1e-7d00-8000-000000000011";
const CREATED = "2026-11-01T09:00:00.000Z";
const EDITED = "2026-11-03T09:00:00.000Z";
const FAKE_CARDS = 5000;

const SERVER = {
  answers: "ok",
  organisation: "Northwind",
  organisationId: ORG,
  release: "0.1.0",
  protocol: 1,
  appFloor: { protocol: 1, release: "0.1.0" },
  accounts: [{ email: EMAIL, password: "correct-horse", role: "member" }],
  members: [
    {
      id: GRACE,
      name: "Grace",
      email: "grace@northwind.dev",
      role: "member",
      deviceCount: 1,
    },
  ],
};

const CONNECT = {
  server: "verdikt.northwind.dev",
  email: EMAIL,
  password: "correct-horse",
};

function theirTask(title: string, updatedAt: string): Record<string, unknown> {
  return {
    id: THEIR_TASK,
    owner: GRACE,
    createdAt: CREATED,
    updatedAt,
    deletedAt: null,
    title,
    repoName: "verdikt",
    repoRemote: "github.com/verdikt-sh/verdikt",
    branch: "feat/theirs",
    archivedAt: null,
  };
}

const THEIR_PLAN = {
  id: THEIR_DOCUMENT,
  owner: GRACE,
  createdAt: CREATED,
  updatedAt: EDITED,
  deletedAt: null,
  taskId: THEIR_TASK,
  path: "plan.md",
  contentHash: "hash-plan",
  size: 12,
};

describe("the team over the host router", () => {
  let directory: string;
  let app: INestApplicationContext;
  let channel: MessageChannel;
  let client: ContractRouterClient<HostContract>;

  async function boot(env: Record<string, string> = {}): Promise<void> {
    const serverFile = join(directory, "test-server.json");
    await writeFile(serverFile, JSON.stringify(SERVER));
    app = await NestFactory.createApplicationContext(
      HostModule.forRoot({
        env: {
          VERDIKT_APP_VERSION: "0.1.0",
          VERDIKT_HOST_ADAPTERS: "fake",
          ...env,
        },
        run: null,
        cipher: SILENT_KEYCHAIN,
        testServerFile: serverFile,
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
  }

  async function connect(): Promise<void> {
    await client.server.connect(CONNECT);
    await vi.waitFor(async () => {
      expect(
        await app.get(ServerService).members(CONNECTED_ORGANISATION_ID),
      ).toHaveLength(1);
    });
  }

  async function pull(
    tasks: Record<string, unknown>[],
    documents: Record<string, unknown>[] = [],
  ): Promise<void> {
    const team = app.get(TeamService);
    const applied = await team.applyRemote({ orgId: ORG, tasks, documents });
    team.touched([...applied.touched, ...applied.dropped]);
  }

  beforeEach(async () => {
    directory = await mkdtemp(join(tmpdir(), "verdikt-host-team-"));
  });

  afterEach(async () => {
    channel.port1.close();
    await app.close();
    await rm(directory, { recursive: true, force: true });
  });

  it("answers an empty board and no task while the app is solo", async () => {
    await boot();

    await expect(client.team.board()).resolves.toEqual({
      members: [],
      cards: [],
      next: expect.any(Number),
    });
    await expect(client.team.task({ taskId: THEIR_TASK })).resolves.toBeNull();
  });

  it("answers the board, me first, and the task of a member, dates as ISO strings", async () => {
    await boot();
    await connect();
    await pull([theirTask("Their task", CREATED)], [THEIR_PLAN]);

    const board = await client.team.board();
    const task = await client.team.task({ taskId: THEIR_TASK });

    const me = (
      await app.get(ServerService).membership(CONNECTED_ORGANISATION_ID)
    )?.memberId;
    expect(board.members).toEqual([
      { id: me, name: "You", you: true },
      { id: GRACE, name: "Grace", you: false },
    ]);
    expect(board.cards).toContainEqual({
      taskId: THEIR_TASK,
      memberId: GRACE,
      title: "Their task",
      documents: {
        count: 1,
        awayBytes: 12,
        isLoading: expect.any(Boolean),
        keptUntil: null,
        isPinned: false,
      },
      changedAt: EDITED,
      activity: null,
    });
    expect(task).toEqual({
      task: {
        taskId: THEIR_TASK,
        title: "Their task",
        repoName: "verdikt",
        repoRemote: "github.com/verdikt-sh/verdikt",
        branch: "feat/theirs",
        createdAt: CREATED,
        archivedAt: null,
      },
      member: { id: GRACE, name: "Grace" },
      activity: null,
      documents: [
        {
          id: THEIR_DOCUMENT,
          path: "plan.md",
          kind: "markdown",
          size: 12,
          updatedAt: EDITED,
          openComments: 0,
          title: null,
          excerpt: null,
          keeping: {
            isAway: true,
            isLoading: expect.any(Boolean),
            keptUntil: null,
            isPinned: false,
          },
        },
      ],
      next: 0,
    });
  });

  it("streams a delta of one card when a row of a member changes, and the task it shows", async () => {
    await boot();
    await connect();
    await pull([theirTask("Their task", CREATED)]);
    const controller = new AbortController();
    const { next } = await client.team.board();
    const board = await client.team.watchBoard(
      { after: next },
      { signal: controller.signal },
    );
    const task = await client.team.watchTask(
      { taskId: THEIR_TASK, after: 0 },
      { signal: controller.signal },
    );
    const shown = await task.next();

    await pull([theirTask("Renamed", EDITED)]);

    const change = await board.next();
    const renamed = await task.next();
    controller.abort();
    expect(shown.value).toMatchObject({ task: { title: "Their task" } });
    expect(change.value).toEqual({
      members: null,
      cards: [
        {
          taskId: THEIR_TASK,
          memberId: GRACE,
          title: "Renamed",
          documents: { ...NOTHING_AWAY, count: 0 },
          changedAt: CREATED,
          activity: null,
        },
      ],
      removed: [],
      next: expect.any(Number),
    });
    expect(renamed.value).toMatchObject({ task: { title: "Renamed" } });
  });

  it("warms a task and answers what stays away, its board card saying so", async () => {
    await boot();
    await connect();
    await pull([theirTask("Their task", CREATED)], [THEIR_PLAN]);

    await expect(client.team.warmTask({ taskId: THEIR_TASK })).resolves.toEqual(
      { downloaded: 0, away: 1 },
    );

    const { cards } = await client.team.board();
    expect(cards[0]?.documents).toMatchObject({ count: 1, awayBytes: 12 });
  });

  it("ends the host's board stream as soon as the page leaves it", async () => {
    await boot();
    await connect();
    const watch = vi.spyOn(app.get(TeamService), "watchBoard");
    const controller = new AbortController();
    const stream = await client.team.watchBoard(
      { after: (await client.team.board()).next },
      { signal: controller.signal },
    );
    await pull([theirTask("Their task", CREATED)]);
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

  it("serves 5,000 fake cards with VERDIKT_FAKE_TEAM, and streams them back in batches of 500 at most", async () => {
    await boot({ VERDIKT_FAKE_TEAM: String(FAKE_CARDS) });
    await connect();

    const board = await client.team.board();
    const controller = new AbortController();
    const stream = await client.team.watchBoard(
      { after: board.next },
      { signal: controller.signal },
    );
    app.get(TeamService).touched(board.cards.map(({ taskId }) => taskId));
    const changes: BoardChange[] = [];
    while (changes.flatMap(({ cards }) => cards).length < FAKE_CARDS) {
      const change = await stream.next();
      if (change.done !== true) {
        changes.push(change.value);
      }
    }
    controller.abort();

    expect(board.cards).toHaveLength(FAKE_CARDS);
    expect(board.members).toHaveLength(50);
    const full = changes.filter(({ cards }) => cards.length === 500);
    expect(full.length).toBeGreaterThanOrEqual(FAKE_CARDS / 500 - 1);
    expect(changes.every(({ cards }) => cards.length <= 500)).toBe(true);
  });

  it("reads the content of a member document in the shape of document.readFile", async () => {
    await boot({ VERDIKT_FAKE_TEAM: "20" });
    await connect();
    const [card] = (await client.team.board()).cards;

    const plan = await client.team.readDocument({
      taskId: card?.taskId ?? "",
      path: "plan.md",
    });
    const missing = await client.team.readDocument({
      taskId: card?.taskId ?? "",
      path: "absent.md",
    });

    expect(plan).toEqual({
      kind: "markdown",
      size: expect.any(Number),
      modifiedAt: expect.any(String),
      content: expect.stringMatching(/^# Plan\n/),
      fingerprint: expect.stringMatching(/^[\da-f]{64}$/),
      tooLarge: false,
    });
    expect(missing).toBeNull();
  });

  it("brings TEAM.DOCUMENT_UNAVAILABLE to the page when the server cannot be read and nothing is cached", async () => {
    await boot();
    await connect();
    await pull([theirTask("Their task", CREATED)], [THEIR_PLAN]);
    await writeFile(
      join(directory, "test-server.json"),
      JSON.stringify({ ...SERVER, answers: "unreachable" }),
    );

    await expect(
      client.team.readDocument({ taskId: THEIR_TASK, path: "plan.md" }),
    ).rejects.toMatchObject({
      code: CORE_EXCEPTION_CODES.TEAM_DOCUMENT_UNAVAILABLE,
    });
  });

  async function shelve({
    hash,
    bytes,
    path = "plan.md",
    kind = "markdown",
  }: {
    hash: string;
    bytes: Uint8Array;
    path?: string;
    kind?: "markdown" | "image";
  }): Promise<void> {
    const server = app.get(ServerService);
    await server.putDocument({
      orgId: CONNECTED_ORGANISATION_ID,
      upload: { hash, kind, bytes },
    });
    const row = {
      visibility: "organization",
      createdAt: CREATED,
      updatedAt: EDITED,
      deletedAt: null,
    };
    await server.pushMutations({
      orgId: CONNECTED_ORGANISATION_ID,
      batch: {
        clientId: randomUUID(),
        mutations: [
          {
            id: 1,
            name: "task.save",
            args: { ...row, id: THEIR_TASK, title: "Their task" },
          },
          {
            id: 2,
            name: "document.save",
            args: {
              ...row,
              id: THEIR_DOCUMENT,
              taskId: THEIR_TASK,
              path,
              contentHash: hash,
              size: bytes.length,
            },
          },
        ],
      },
    });
  }

  it("reads a member's image as a file with its media type, and none for an unknown path", async () => {
    await boot();
    await connect();
    const bytes = Uint8Array.from([
      0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
    ]);
    const contentHash = createHash("sha256").update(bytes).digest("hex");
    await shelve({
      hash: contentHash,
      bytes,
      path: "diagram.png",
      kind: "image",
    });
    await pull(
      [theirTask("Their task", CREATED)],
      [{ ...THEIR_PLAN, path: "diagram.png", contentHash, size: bytes.length }],
    );

    const read = await client.team.readDocumentBytes({
      taskId: THEIR_TASK,
      path: "diagram.png",
    });
    const missing = await client.team.readDocumentBytes({
      taskId: THEIR_TASK,
      path: "absent.png",
    });

    expect(read?.file).toBeInstanceOf(File);
    expect(read?.file.name).toBe("diagram.png");
    expect(read?.mediaType).toBe("image/png");
    expect(read?.size).toBe(bytes.length);
    expect(new Uint8Array(await read!.file.arrayBuffer())).toEqual(bytes);
    expect(missing).toBeNull();
  });

  it("answers the path of a member document's copy, or none when it cannot be had", async () => {
    await boot();
    await connect();
    const bytes = new TextEncoder().encode("# Plan\n");
    const contentHash = createHash("sha256").update(bytes).digest("hex");
    await shelve({ hash: contentHash, bytes });
    await pull(
      [theirTask("Their task", CREATED)],
      [{ ...THEIR_PLAN, contentHash, size: bytes.length }],
    );

    const kept = await client.team.documentPath({
      taskId: THEIR_TASK,
      path: "plan.md",
    });
    const missing = await client.team.documentPath({
      taskId: THEIR_TASK,
      path: "absent.md",
    });

    expect(Object.keys(kept)).toEqual(["path"]);
    expect(kept.path).toMatch(
      new RegExp(`/shared-documents/${ORG}/${THEIR_TASK}/repo/plan\\.md$`),
    );
    expect(missing).toStrictEqual({ path: null });
  });

  it("brings the documents of a member's task onto this device when the page points at it", async () => {
    await boot();
    await connect();
    const bytes = new TextEncoder().encode("diagram");
    const contentHash = createHash("sha256").update(bytes).digest("hex");
    await shelve({ hash: contentHash, bytes, kind: "image" });
    await pull(
      [theirTask("Their task", CREATED)],
      [{ ...THEIR_PLAN, path: "diagram.png", contentHash, size: bytes.length }],
    );

    await expect(client.team.warmTask({ taskId: THEIR_TASK })).resolves.toEqual(
      { downloaded: 1, away: 0 },
    );

    const asked = vi
      .spyOn(app.get(ServerService), "readDocument")
      .mockRejectedValue(new Error("the server cannot be read"));
    await client.team.warmTask({ taskId: THEIR_TASK });
    expect(asked).not.toHaveBeenCalled();
    const read = await client.team.readDocumentBytes({
      taskId: THEIR_TASK,
      path: "diagram.png",
    });
    expect(read?.size).toBe(bytes.length);
  });

  it("refuses a document path asked for a task id that is not one", async () => {
    await boot();

    await expect(
      client.team.documentPath({ taskId: "../../etc", path: "plan.md" }),
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });
  });

  async function aRepo(root = "/code/platform"): Promise<string> {
    app.get(SystemService).markReady();
    const fakes = fakeTaskCreationOf(app);
    fakes.git.addRepository({ root, userName: "Alex" });
    fakes.picker.answer(root);
    const repo = await client.repo.add();
    return repo?.id ?? "";
  }

  it("picks up a member task under its own id, in the repository it names, and lists it among my tasks with its member", async () => {
    await boot();
    await connect();
    await pull([theirTask("Their task", CREATED)], [THEIR_PLAN]);
    const repoId = await aRepo();

    const task = await client.team.pickUp({ taskId: THEIR_TASK, repoId });

    expect(task).toMatchObject({
      id: THEIR_TASK,
      title: "Their task",
      pickedUp: { memberName: "Grace" },
      repoName: "platform",
      state: "on",
    });
    const { tasks } = await client.task.list();
    expect(tasks.map(({ id, pickedUp }) => ({ id, pickedUp }))).toEqual([
      {
        id: THEIR_TASK,
        pickedUp: { memberName: "Grace", memberTaskState: "on" },
      },
    ]);
  });

  it("tells the page the repository a member task would be picked up in, or none when no repository of this device matches it", async () => {
    await boot();
    await connect();
    await pull([theirTask("Their task", CREATED)], [THEIR_PLAN]);
    await aRepo();

    await expect(
      client.team.pickUpRepo({ taskId: THEIR_TASK }),
    ).resolves.toEqual({ repo: null, settled: false });

    const repoId = await aRepo("/code/verdikt");

    await expect(
      client.team.pickUpRepo({ taskId: THEIR_TASK }),
    ).resolves.toEqual({
      repo: { id: repoId, name: "verdikt" },
      settled: false,
    });
  });

  it("brings TEAM.PICK_UP_REPO_UNKNOWN to the page when no repository of this device matches the member task", async () => {
    await boot();
    await connect();
    await pull([theirTask("Their task", CREATED)], [THEIR_PLAN]);
    await aRepo();

    await expect(
      client.team.pickUp({ taskId: THEIR_TASK, repoId: null }),
    ).rejects.toMatchObject({
      code: CORE_EXCEPTION_CODES.TEAM_PICK_UP_REPO_UNKNOWN,
    });
    await expect(client.task.list()).resolves.toEqual({
      tasks: [],
      flowConversations: [],
      toolConversations: [],
    });
  });

  it("brings TEAM.MEMBER_TASK_GONE to the page when the member task is no longer shared", async () => {
    await boot();
    await connect();
    const repoId = await aRepo();

    await expect(
      client.team.pickUp({ taskId: THEIR_TASK, repoId }),
    ).rejects.toMatchObject({
      code: CORE_EXCEPTION_CODES.TEAM_MEMBER_TASK_GONE,
    });
    await expect(client.task.list()).resolves.toEqual({
      tasks: [],
      flowConversations: [],
      toolConversations: [],
    });
  });

  it("puts down a member task I picked up, taking it out of my tasks, and brings TEAM.NOT_PICKED_UP to the page when it is not picked up", async () => {
    await boot();
    await connect();
    await pull([theirTask("Their task", CREATED)], [THEIR_PLAN]);
    const repoId = await aRepo();
    await client.team.pickUp({ taskId: THEIR_TASK, repoId });

    await expect(client.team.putDown({ taskId: THEIR_TASK })).resolves.toBe(
      null,
    );

    await expect(client.task.list()).resolves.toEqual({
      tasks: [],
      flowConversations: [],
      toolConversations: [],
    });
    await expect(
      client.team.putDown({ taskId: THEIR_TASK }),
    ).rejects.toMatchObject({ code: CORE_EXCEPTION_CODES.TEAM_NOT_PICKED_UP });
  });
});
