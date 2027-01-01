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
import {
  type FakeTaskCreation,
  fakeTaskCreationOf,
} from "@repo/core/test-utils/task-creation-testing";
import { CommandQuestionFeed } from "@repo/host/command/command-question-feed";
import { CommandWrites } from "@repo/host/command/command-writes";
import { HostModule } from "@repo/host/host.module";
import { hostRouter } from "@repo/host/rpc/host.router";
import { HostRpcServer } from "@repo/host/rpc/rpc.server";
import type {
  DocumentListChange,
  HostContract,
  WorktreeFileList,
} from "@repo/sdk";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const SILENT_KEYCHAIN = {
  encrypt: () => Promise.resolve(null),
  decrypt: () => Promise.resolve(null),
};
const ROOT = "/code/platform";
const TASK_ID = "0190a3c2-7b1e-7c00-8000-000000000001";
const WORKTREE = "/fake/home/Verdikt/worktrees/platform/fix-the-login";
const FOLDER = `${WORKTREE}/.verdikt/tasks/fix-the-login`;
const AT = new Date("2026-11-10T08:00:00.000Z");

let app: INestApplicationContext;
let channel: MessageChannel;
let client: ContractRouterClient<HostContract>;
let fakes: FakeTaskCreation;

function codeOf(value: unknown): string {
  if (!(value instanceof ORPCError)) {
    throw new TypeError("expected an ORPCError");
  }
  return value.code;
}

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
  fakes = fakeTaskCreationOf(app);
  fakes.git.addRepository({ root: ROOT, userName: "Ada Lovelace" });
  fakes.picker.answer(ROOT);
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
});

afterEach(async () => {
  channel.port1.close();
  await app.close();
});

describe("the documents and files of a task over the host router", () => {
  it("reads an image as a File with its bytes and media type, and none that is gone", async () => {
    const png = Uint8Array.from([
      0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
    ]);
    fakes.disk.writeBytes({ path: `${FOLDER}/shot.png`, bytes: png });

    const read = await client.document.readBytes({
      taskId: TASK_ID,
      path: ".verdikt/tasks/fix-the-login/shot.png",
    });

    expect(read?.file).toBeInstanceOf(File);
    expect(read?.file.name).toBe("shot.png");
    expect(read?.file.type).toBe("image/png");
    expect(new Uint8Array((await read?.file.arrayBuffer()) ?? [])).toEqual(png);
    expect(read).toMatchObject({ mediaType: "image/png", size: 8 });
    await expect(
      client.document.readBytes({
        taskId: TASK_ID,
        path: ".verdikt/tasks/fix-the-login/gone.pdf",
      }),
    ).resolves.toBeNull();
  });

  it("refuses to read a markdown document as bytes", async () => {
    fakes.disk.writeFile({ path: `${FOLDER}/plan.md`, content: "# Plan" });

    const [error] = await safe(
      client.document.readBytes({
        taskId: TASK_ID,
        path: ".verdikt/tasks/fix-the-login/plan.md",
      }),
    );

    expect(codeOf(error)).toBe("DOCUMENT.NOT_DRAWN");
  });

  it("reads a document of the task folder whole, and none that is not there", async () => {
    fakes.disk.writeFile({
      path: `${FOLDER}/plan.md`,
      content: "# Plan",
      at: AT,
    });

    await expect(
      client.document.read({ taskId: TASK_ID, name: "plan.md" }),
    ).resolves.toEqual({
      kind: "markdown",
      size: 6,
      modifiedAt: "2026-11-10T08:00:00.000Z",
      content: "# Plan",
      fingerprint:
        "1ee55b7ae632bd99dfea4f2d791ff06b1119975e96d4f822050923e7499f44cb",
      tooLarge: false,
    });
    await expect(
      client.document.read({ taskId: TASK_ID, name: "gone.md" }),
    ).resolves.toBeNull();
  });

  it("reads a file of the worktree by its path, and none for a path that leaves it", async () => {
    fakes.disk.writeFile({ path: `${WORKTREE}/src/app.ts`, content: "a" });

    await expect(
      client.document.readFile({ taskId: TASK_ID, path: "src/app.ts" }),
    ).resolves.toMatchObject({ kind: "text", content: "a" });
    await expect(
      client.document.readFile({ taskId: TASK_ID, path: "../../secret" }),
    ).resolves.toBeNull();
  });

  it("checks many paths in one call, in the order asked", async () => {
    fakes.disk.writeFile({ path: `${WORKTREE}/src/app.ts`, content: "a" });

    await expect(
      client.document.checkPaths({
        taskId: TASK_ID,
        paths: ["src/gone.ts", "src/app.ts", "/etc/hosts"],
      }),
    ).resolves.toEqual({
      paths: [
        { path: "src/gone.ts", kind: null },
        { path: "src/app.ts", kind: "text" },
        { path: "/etc/hosts", kind: null },
      ],
    });
  });

  it("lists only the documents of the task folder, not a Markdown file elsewhere in the worktree", async () => {
    fakes.disk.writeFile({
      path: `${WORKTREE}/docs/rate-limits.md`,
      content: "# Rate limits",
    });

    const { documents } = await client.document.list({ taskId: TASK_ID });

    expect(documents.map((document) => document.path)).toEqual([
      ".verdikt/tasks/fix-the-login/task.md",
    ]);
  });

  it("deletes a document of the task folder, never the initial prompt", async () => {
    fakes.disk.writeFile({ path: `${FOLDER}/plan.md`, content: "# Plan" });

    await expect(
      client.document.delete({
        taskId: TASK_ID,
        paths: [".verdikt/tasks/fix-the-login/plan.md"],
      }),
    ).resolves.toBeNull();
    const prompt = await safe(
      client.document.delete({
        taskId: TASK_ID,
        paths: [".verdikt/tasks/fix-the-login/task.md"],
      }),
    );

    expect(codeOf(prompt.error)).toBe("DOCUMENT.NOT_DELETABLE");
    await expect(
      client.document.list({ taskId: TASK_ID }),
    ).resolves.toMatchObject({ documents: [{ name: "task.md" }] });
  });

  it("refuses an empty name, and more than 500 paths at once", async () => {
    const empty = await safe(
      client.document.read({ taskId: TASK_ID, name: "" }),
    );
    const many = await safe(
      client.document.checkPaths({
        taskId: TASK_ID,
        paths: Array.from({ length: 501 }, () => "a.ts"),
      }),
    );

    expect(codeOf(empty.error)).toBe("BAD_REQUEST");
    expect(codeOf(many.error)).toBe("BAD_REQUEST");
  });
});

async function take(
  changes: AsyncIterator<DocumentListChange>,
): Promise<DocumentListChange> {
  const { done, value } = await changes.next();
  if (done === true) {
    throw new Error("the stream of documents ended");
  }
  return value;
}

function namesOf(change: DocumentListChange): string[] {
  return change.documents.map((document) => document.name);
}

describe("the stream of a task's documents over the host router", () => {
  it("sends the list from cursor 0, then the list each time a document is written", async () => {
    const controller = new AbortController();
    const stream = await client.document.watchList(
      { taskId: TASK_ID, after: 0 },
      { signal: controller.signal },
    );
    const changes = stream[Symbol.asyncIterator]();

    const first = await take(changes);
    fakes.disk.writeFile({ path: `${FOLDER}/plan.md`, content: "# Plan" });
    await app.get(DocumentService).rescan(TASK_ID);
    const second = await take(changes);

    expect(namesOf(first)).toEqual(["task.md"]);
    expect(namesOf(second)).toEqual(["plan.md", "task.md"]);
    expect(second.next).toBeGreaterThan(first.next);
    controller.abort();
  });

  it("sends nothing to a second stream already at the last list, until it changes", async () => {
    const opened = new AbortController();
    const firstStream = await client.document.watchList(
      { taskId: TASK_ID, after: 0 },
      { signal: opened.signal },
    );
    const { next } = await take(firstStream[Symbol.asyncIterator]());
    const controller = new AbortController();
    const stream = await client.document.watchList(
      { taskId: TASK_ID, after: next },
      { signal: controller.signal },
    );
    const waiting = stream[Symbol.asyncIterator]().next();

    fakes.disk.writeFile({ path: `${FOLDER}/plan.md`, content: "# Plan" });
    await app.get(DocumentService).rescan(TASK_ID);

    await expect(waiting).resolves.toMatchObject({
      done: false,
      value: { documents: [{ name: "plan.md" }, { name: "task.md" }] },
    });
    controller.abort();
    opened.abort();
  });

  it("ends the host's stream as soon as the page leaves it", async () => {
    const watch = vi.spyOn(app.get(DocumentService), "watchList");
    const controller = new AbortController();
    const stream = await client.document.watchList(
      { taskId: TASK_ID, after: 0 },
      { signal: controller.signal },
    );
    await stream[Symbol.asyncIterator]().next();
    const hosted = watch.mock.results[0]?.value as AsyncGenerator;

    controller.abort();

    await vi.waitFor(() => {
      expect(watch.mock.calls[0]?.[1].signal?.aborted).toBe(true);
    });
    await expect(hosted.next()).resolves.toEqual({
      done: true,
      value: undefined,
    });
  });
});

async function nextFiles(
  changes: AsyncIterator<WorktreeFileList>,
): Promise<WorktreeFileList> {
  const { done, value } = await changes.next();
  if (done === true) {
    throw new Error("the stream of files ended");
  }
  return value;
}

describe("the files of a worktree over the host router", () => {
  it("lists the files of the task's worktree, then answers from memory", async () => {
    fakes.files.plant(WORKTREE, ["src/app.ts", "README.md"]);

    const first = await client.document.listFiles({ taskId: TASK_ID });

    expect(first).toEqual({
      files: ["README.md", "src/app.ts"],
      truncated: false,
      next: first.next,
    });
    await expect(
      client.document.listFiles({ taskId: TASK_ID }),
    ).resolves.toEqual(first);
  });

  it("fails the first listing of a worktree that could not be scanned", async () => {
    fakes.files.answer(TASK_ID, null);

    const listed = await safe(client.document.listFiles({ taskId: TASK_ID }));

    expect(codeOf(listed.error)).toBe("INTERNAL_SERVER_ERROR");
  });

  it("streams the files from cursor 0, then the list a rescan changed", async () => {
    fakes.files.plant(WORKTREE, ["a.ts"]);
    const controller = new AbortController();
    const stream = await client.document.watchFiles(
      { taskId: TASK_ID, after: 0 },
      { signal: controller.signal },
    );
    const changes = stream[Symbol.asyncIterator]();

    const first = await nextFiles(changes);
    fakes.files.plant(WORKTREE, ["a.ts", "b.ts"]);
    await app.get(DocumentService).rescan(TASK_ID);
    const second = await nextFiles(changes);

    expect(first.files).toEqual(["a.ts"]);
    expect(second.files).toEqual(["a.ts", "b.ts"]);
    expect(second.next).toBeGreaterThan(first.next);
    controller.abort();
  });

  it("ends the host's stream of files as soon as the page leaves it", async () => {
    fakes.files.plant(WORKTREE, ["a.ts"]);
    const watch = vi.spyOn(app.get(DocumentService), "watchFiles");
    const controller = new AbortController();
    const stream = await client.document.watchFiles(
      { taskId: TASK_ID, after: 0 },
      { signal: controller.signal },
    );
    await stream[Symbol.asyncIterator]().next();
    const hosted = watch.mock.results[0]?.value as AsyncGenerator;

    controller.abort();

    await vi.waitFor(() => {
      expect(watch.mock.calls[0]?.[1].signal?.aborted).toBe(true);
    });
    await expect(hosted.next()).resolves.toEqual({
      done: true,
      value: undefined,
    });
  });
});
