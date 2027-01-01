import { spawnSync } from "node:child_process";
import {
  mkdir,
  mkdtemp,
  readFile,
  realpath,
  rm,
  symlink,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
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
import { WorktreeService } from "@repo/core/modules/worktree/worktree.service";
import { CommandQuestionFeed } from "@repo/host/command/command-question-feed";
import { CommandWrites } from "@repo/host/command/command-writes";
import { HostModule } from "@repo/host/host.module";
import { hostRouter } from "@repo/host/rpc/host.router";
import { HostRpcServer } from "@repo/host/rpc/rpc.server";
import type { DocumentListChange, HostContract } from "@repo/sdk";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

const SILENT_KEYCHAIN = {
  encrypt: () => Promise.resolve(null),
  decrypt: () => Promise.resolve(null),
};
const TASK_ID = "0190a3c2-7b1e-7c00-8000-0000000000d1";
const PROMPT = "Fix the login\n\nIt fails on Safari.";
const TEST_TIMEOUT_MS = 30_000;
const FOLDER_AGE_MS = 600;

let directory: string;
let repoRoot: string;
let app: INestApplicationContext;
let channel: MessageChannel;
let client: ContractRouterClient<HostContract>;
let worktree: string;
let madeAt: number;

async function take(
  changes: AsyncIterator<DocumentListChange>,
): Promise<string[]> {
  const { done, value } = await changes.next();
  if (done === true) {
    throw new Error("the stream of documents ended");
  }
  return value.documents.map((document) => document.name);
}

async function takeUntil(
  changes: AsyncIterator<DocumentListChange>,
  names: string[],
): Promise<void> {
  let listed = await take(changes);
  while (listed.toSorted().join("\n") !== names.toSorted().join("\n")) {
    listed = await take(changes);
  }
}

function git(args: string[]): void {
  const done = spawnSync("git", args, { cwd: repoRoot, encoding: "utf8" });
  if (done.status !== 0) {
    throw new Error(`git ${args.join(" ")} failed: ${done.stderr}`);
  }
}

async function makeRepository(): Promise<void> {
  repoRoot = join(directory, "platform");
  await mkdir(join(repoRoot, "src"), { recursive: true });
  await writeFile(join(repoRoot, "src", "app.ts"), "export const a = 1;\n");
  git(["init", "--initial-branch=main"]);
  git(["add", "."]);
  git(["commit", "-m", "First"]);
}

beforeEach(async () => {
  directory = await realpath(await mkdtemp(join(tmpdir(), "verdikt-docs-")));
  await makeRepository();
  app = await NestFactory.createApplicationContext(
    HostModule.forRoot({
      env: {
        VERDIKT_APP_VERSION: "9.9.9",
        VERDIKT_HOST_ADAPTERS: "native",
        VERDIKT_SHELL_ENV: "skip",
        VERDIKT_DB_PATH: join(directory, "app.db"),
      },
      run: null,
      cipher: SILENT_KEYCHAIN,
      testServerFile: null,
      pickFolder: () => Promise.resolve(repoRoot),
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
  const repo = await client.repo.add();
  const made = await app.get(WorktreeService).create(
    {
      taskId: TASK_ID,
      repoId: repo?.id ?? "",
      repoRoot,
      repoName: repo?.name ?? "",
      title: "Fix the login",
      prompt: PROMPT,
    },
    () => Promise.resolve(),
  );
  worktree = await realpath(made.path ?? "");
  madeAt = Date.now();
}, TEST_TIMEOUT_MS);

afterEach(async () => {
  channel.port1.close();
  await app.close();
  await rm(worktree, { recursive: true, force: true });
  await rm(`${worktree}2`, { recursive: true, force: true });
  await rm(directory, { recursive: true, force: true });
});

describe("the documents and files of a real worktree", () => {
  it(
    "reads the task's prompt and a file of the worktree, and refuses what leaves it",
    async () => {
      await writeFile(join(directory, "secret.md"), "secret");
      await symlink(join(directory, "secret.md"), join(worktree, "secret.md"));

      await expect(
        client.document.read({ taskId: TASK_ID, name: "task.md" }),
      ).resolves.toMatchObject({
        kind: "markdown",
        content: PROMPT,
        tooLarge: false,
      });
      await expect(
        client.document.readFile({ taskId: TASK_ID, path: "src/app.ts" }),
      ).resolves.toMatchObject({
        kind: "text",
        content: "export const a = 1;\n",
      });
      await expect(
        client.document.readFile({ taskId: TASK_ID, path: "../secret.md" }),
      ).resolves.toBeNull();
      await expect(
        client.document.readFile({ taskId: TASK_ID, path: "secret.md" }),
      ).resolves.toBeNull();
      await expect(
        client.document.checkPaths({
          taskId: TASK_ID,
          paths: ["src/app.ts", "secret.md", "src/gone.ts", "src"],
        }),
      ).resolves.toEqual({
        paths: [
          { path: "src/app.ts", kind: "text" },
          { path: "secret.md", kind: null },
          { path: "src/gone.ts", kind: null },
          { path: "src", kind: null },
        ],
      });
    },
    TEST_TIMEOUT_MS,
  );

  it(
    "opens a file with the custom command at the top of the Open in list",
    async () => {
      const witness = join(directory, "opened.txt");
      const { items } = await client.openIn.list();
      await client.openIn.save({
        items: [
          {
            id: "8b0f6e8e-1d1a-4c51-9f6e-2b1d8a1f0c11",
            kind: "command",
            name: "Witness",
            command: `printf %s {path} > '${witness}'`,
          },
          ...items,
        ],
      });

      await expect(
        client.openIn.openFile({
          taskId: TASK_ID,
          path: "src/app.ts",
          with: null,
        }),
      ).resolves.toMatchObject({ outcome: "opened", name: "Witness" });
      await expect(readFile(witness, "utf8")).resolves.toBe(
        join(worktree, "src", "app.ts"),
      );
    },
    TEST_TIMEOUT_MS,
  );

  it(
    "streams a document the moment it is written in the task folder, and watches the folder again after it is made anew",
    async () => {
      const folder = join(worktree, ".verdikt", "tasks", "fix-the-login");
      const controller = new AbortController();
      const stream = await client.document.watchList(
        { taskId: TASK_ID, after: 0 },
        { signal: controller.signal },
      );
      const changes = stream[Symbol.asyncIterator]();

      await expect(take(changes)).resolves.toEqual(["task.md"]);
      await writeFile(join(folder, "plan.md"), "# Plan");
      await expect(take(changes)).resolves.toEqual(
        expect.arrayContaining(["task.md", "plan.md"]),
      );

      await delay(Math.max(0, madeAt + FOLDER_AGE_MS - Date.now()));
      await rm(folder, { recursive: true, force: true });
      await takeUntil(changes, []);

      await mkdir(folder);
      await writeFile(join(folder, "task.md"), PROMPT);
      await app.get(DocumentService).rescan(TASK_ID);
      await expect(take(changes)).resolves.toEqual(["task.md"]);
      await writeFile(join(folder, "review.md"), "# Review");
      await expect(take(changes)).resolves.toEqual(
        expect.arrayContaining(["task.md", "review.md"]),
      );
      controller.abort();
    },
    TEST_TIMEOUT_MS,
  );

  it(
    "lists the files of the worktree with its task folder and without .git, and streams a file a rescan finds",
    async () => {
      const listed = await client.document.listFiles({ taskId: TASK_ID });

      expect(listed).toEqual({
        files: [".verdikt/tasks/fix-the-login/task.md", "src/app.ts"],
        truncated: false,
        next: listed.next,
      });

      const controller = new AbortController();
      const stream = await client.document.watchFiles(
        { taskId: TASK_ID, after: listed.next },
        { signal: controller.signal },
      );
      const changes = stream[Symbol.asyncIterator]();
      const waiting = changes.next();
      await writeFile(join(worktree, "src", "login.ts"), "export {};\n");
      await app.get(DocumentService).rescan(TASK_ID);

      await expect(waiting).resolves.toMatchObject({
        done: false,
        value: {
          files: [
            ".verdikt/tasks/fix-the-login/task.md",
            "src/app.ts",
            "src/login.ts",
          ],
          truncated: false,
        },
      });
      controller.abort();
    },
    TEST_TIMEOUT_MS,
  );
});
