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
import { CommandBus, EventBus, QueryBus } from "@nestjs/cqrs";
import { createORPCClient, ORPCError, safe } from "@orpc/client";
import { RPCLink } from "@orpc/client/message-port";
import type { ContractRouterClient } from "@orpc/contract";
import { ArchiveService } from "@repo/core/modules/archive/archive.service";
import { DocumentService } from "@repo/core/modules/document/document.service";
import { FlowService } from "@repo/core/modules/flow/flow.service";
import { ScriptService } from "@repo/core/modules/script/script.service";
import { SessionFileWrittenEvent } from "@repo/core/modules/session/domain/session/session-file-written.event";
import { SessionService } from "@repo/core/modules/session/session.service";
import { SyncService } from "@repo/core/modules/sync/sync.service";
import { SystemService } from "@repo/core/modules/system/system.service";
import { TeamService } from "@repo/core/modules/team/team.service";
import { WorktreeService } from "@repo/core/modules/worktree/worktree.service";
import { HostModule } from "@repo/host/host.module";
import { hostRouter } from "@repo/host/rpc/host.router";
import { HostRpcServer } from "@repo/host/rpc/rpc.server";
import type { DocumentListChange, HostContract } from "@repo/sdk";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const SILENT_KEYCHAIN = {
  encrypt: () => Promise.resolve(null),
  decrypt: () => Promise.resolve(null),
};
const TASK_ID = "0190a3c2-7b1e-7c00-8000-0000000000d1";
const PROMPT = "Fix the login\n\nIt fails on Safari.";
const TEST_TIMEOUT_MS = 30_000;
const FOLDER_AGE_MS = 600;
const SESSION_ID = "0190a3c2-7b1e-7c00-9000-0000000000d1";
const OFFER_SETTLES_MS = 100;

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

function codeOf(value: unknown): string {
  return value instanceof ORPCError ? value.code : "none";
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
    documents: app.get(DocumentService),
    archives: app.get(ArchiveService),
    sync: app.get(SyncService),
    team: app.get(TeamService),
    flows: app.get(FlowService),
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
    "adds a Markdown file of the worktree to the documents, read by its path",
    async () => {
      await mkdir(join(worktree, "docs"), { recursive: true });
      await writeFile(
        join(worktree, "docs", "x.md"),
        "# Rate limits\n\nOne bucket per key.",
      );

      await client.document.add({ taskId: TASK_ID, path: "docs/x.md" });

      const { documents } = await client.document.list({ taskId: TASK_ID });
      expect(documents[1]).toMatchObject({
        name: "docs/x.md",
        path: "docs/x.md",
        title: "Rate limits",
        excerpt: "One bucket per key.",
        addedAt: expect.any(String),
      });
    },
    TEST_TIMEOUT_MS,
  );

  it(
    "refuses to add a link that leaves the worktree, a file named by its absolute path, and a file that is not a document",
    async () => {
      await writeFile(join(directory, "secret.md"), "secret");
      await symlink(join(directory, "secret.md"), join(worktree, "secret.md"));

      const outside = await safe(
        client.document.add({ taskId: TASK_ID, path: "secret.md" }),
      );
      const kind = await safe(
        client.document.add({ taskId: TASK_ID, path: "src/app.ts" }),
      );
      await writeFile(join(worktree, "notes.md"), "# Notes");
      const absolute = await safe(
        client.document.add({
          taskId: TASK_ID,
          path: join(worktree, "notes.md"),
        }),
      );

      expect(codeOf(outside.error)).toBe("DOCUMENT.NOT_IN_TASK");
      expect(codeOf(absolute.error)).toBe("DOCUMENT.NOT_IN_TASK");
      expect(codeOf(kind.error)).toBe("DOCUMENT.KIND_REFUSED");
      await expect(
        client.document.list({ taskId: TASK_ID }),
      ).resolves.toMatchObject({ documents: [{ name: "task.md" }] });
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
        client.openIn.openFile({ taskId: TASK_ID, path: "src/app.ts" }),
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
      await expect(take(changes)).resolves.toEqual([]);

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

  it(
    "offers a file a session wrote by its real absolute path, and nothing from a sibling folder whose name starts like the worktree",
    async () => {
      await mkdir(join(worktree, "docs"));
      await writeFile(join(worktree, "docs", "rate-limits.md"), "# Limits");
      await mkdir(join(`${worktree}2`, "docs"), { recursive: true });
      await writeFile(join(`${worktree}2`, "docs", "notes.md"), "# Notes");
      const events = app.get(EventBus);

      events.publish(
        new SessionFileWrittenEvent(
          TASK_ID,
          SESSION_ID,
          join(`${worktree}2`, "docs", "notes.md"),
        ),
      );
      events.publish(
        new SessionFileWrittenEvent(
          TASK_ID,
          SESSION_ID,
          join(worktree, "docs", "rate-limits.md"),
        ),
      );

      await vi.waitFor(async () => {
        const { offers } = await client.document.list({ taskId: TASK_ID });
        expect(offers.map((offer) => offer.path)).toEqual([
          "docs/rate-limits.md",
        ]);
      });
      await delay(OFFER_SETTLES_MS);
      const { offers } = await client.document.list({ taskId: TASK_ID });
      expect(offers.map((offer) => offer.path)).toEqual([
        "docs/rate-limits.md",
      ]);
    },
    TEST_TIMEOUT_MS,
  );
});
