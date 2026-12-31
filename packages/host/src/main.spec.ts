import type { ChildProcess } from "node:child_process";
import { fork, spawn } from "node:child_process";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

import { sqliteMigrations } from "@repo/db/sqlite/sqlite.migrations";
import {
  HOST_ENV,
  HOST_FATAL,
  HOST_FATAL_REASON,
  HOST_MIGRATING,
  HOST_PAGE_GONE,
  HOST_SECRET_ANSWER,
  HOST_SECRET_REQUEST,
  HOST_PTY_CHANNEL,
  HOST_READY,
  HOST_SHUTDOWN,
  HOST_SHORTCUT_CHANGES,
  HOST_THEME,
  HOST_WAKE,
  isHostToParentMessage,
} from "@repo/host/host-protocol";
import type { HostToParentMessage } from "@repo/host/host-protocol";
import {
  electronParentPort,
  HOST_EXEC_ARGV,
  hostEnv,
  PARENT_PORT_CHANNEL_CLOSED,
  PARENT_PORT_EARLY_MESSAGE,
  PARENT_PORT_OPEN_TERMINAL,
  PARENT_PORT_RESIZE_TERMINAL,
  PARENT_PORT_SEND_CHANNEL,
} from "@repo/host/test/process-probe";
import Database from "better-sqlite3";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

const SHUTDOWN_TIMEOUT_MS = 3000;
const EXIT_AT_MOST_MS = 20_000;
const TEST_TIMEOUT_MS = 60_000;
const packageRoot = fileURLToPath(new URL("..", import.meta.url));
const entry = fileURLToPath(new URL("entry.ts", import.meta.url));

type Exit = { code: number | null; signal: NodeJS.Signals | null };

type RunningHost = {
  child: ChildProcess;
  messages: HostToParentMessage[];
  output: () => string;
  stdout: () => string;
  bootOutcome: Promise<HostToParentMessage>;
  exited: Promise<Exit>;
};

let directory: string;
let hosts: ChildProcess[];
let orphans: number[];

function startHost(
  env: Record<string, string>,
  preload: string[] = [],
): RunningHost {
  const child = fork(entry, [], {
    cwd: packageRoot,
    execArgv: [...HOST_EXEC_ARGV, ...preload],
    env: { ...hostEnv(directory), ...env },
    stdio: ["ignore", "pipe", "pipe", "ipc"],
  });
  hosts.push(child);
  const chunks: string[] = [];
  const stdout: string[] = [];
  child.stdout?.on("data", (chunk: Buffer) => {
    chunks.push(chunk.toString());
    stdout.push(chunk.toString());
  });
  child.stderr?.on("data", (chunk: Buffer) => chunks.push(chunk.toString()));
  const messages: HostToParentMessage[] = [];
  const bootOutcome = new Promise<HostToParentMessage>((resolve, reject) => {
    child.on("message", (message) => {
      if (
        isHostToParentMessage(message) &&
        message.type !== HOST_SECRET_REQUEST
      ) {
        messages.push(message);
        if (message.type !== HOST_MIGRATING) resolve(message);
      }
    });
    child.once("exit", (code, signal) =>
      reject(
        new Error(
          `host exited (${String(code)}, ${String(signal)}) before it was ready or failed:\n${chunks.join("")}`,
        ),
      ),
    );
  });
  const exited = new Promise<Exit>((resolve) => {
    child.once("exit", (code, signal) => resolve({ code, signal }));
  });
  return {
    child,
    messages,
    output: () => chunks.join(""),
    stdout: () => stdout.join(""),
    bootOutcome,
    exited,
  };
}

const intermediateParent = `
const { fork } = require("node:child_process");
const host = fork(process.argv[1], [], {
  execArgv: ${JSON.stringify(HOST_EXEC_ARGV)},
  stdio: ["ignore", "inherit", "inherit", "ipc"],
});
host.on("message", (message) => process.send({ hostPid: host.pid, message }));
`;

function seamHook(hook: string): string[] {
  const code = `import { registerHooks } from "node:module"; registerHooks({ ${hook} });`;
  return ["--import", `data:text/javascript,${encodeURIComponent(code)}`];
}

const ABSENT_SEAM = seamHook(
  `resolve: (specifier, context, next) => next(specifier.endsWith("/test-agents") ? "./no-such-seam.mjs" : specifier, context)`,
);
const BROKEN_SEAM = seamHook(
  `load: (url, context, next) => url.includes("/test-agents.") ? { format: "module", source: "throw new Error('seam failed to load')", shortCircuit: true } : next(url, context)`,
);

type OrphanedHost = {
  parent: ChildProcess;
  hostPid: Promise<number>;
  output: () => string;
};

function startHostUnderIntermediateParent(): OrphanedHost {
  const parent = spawn(process.execPath, ["-e", intermediateParent, entry], {
    cwd: packageRoot,
    env: hostEnv(directory),
    stdio: ["ignore", "pipe", "pipe", "ipc"],
  });
  hosts.push(parent);
  const chunks: string[] = [];
  parent.stdout?.on("data", (chunk: Buffer) => chunks.push(chunk.toString()));
  parent.stderr?.on("data", (chunk: Buffer) => chunks.push(chunk.toString()));
  const hostPid = new Promise<number>((resolve, reject) => {
    parent.on("message", (relayed) => {
      const hostPidValue: unknown = Reflect.get(Object(relayed), "hostPid");
      const message: unknown = Reflect.get(Object(relayed), "message");
      if (
        typeof hostPidValue === "number" &&
        isHostToParentMessage(message) &&
        message.type === HOST_READY
      ) {
        orphans.push(hostPidValue);
        resolve(hostPidValue);
      }
    });
    parent.once("exit", () =>
      reject(
        new Error(
          `parent exited before the host was ready:\n${chunks.join("")}`,
        ),
      ),
    );
  });
  return { parent, hostPid, output: () => chunks.join("") };
}

function isAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

async function waitUntilGone(pid: number): Promise<void> {
  while (isAlive(pid)) {
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
}

function logLines(host: RunningHost): Record<string, unknown>[] {
  return host
    .stdout()
    .split("\n")
    .filter((line) => line !== "")
    .map((line): Record<string, unknown> => JSON.parse(line));
}

function outcomes(host: RunningHost): HostToParentMessage["type"][] {
  return host.messages
    .map((message) => message.type)
    .filter((type) => type !== HOST_MIGRATING);
}

async function waitForReady(
  host: RunningHost,
): Promise<Extract<HostToParentMessage, { type: typeof HOST_READY }>> {
  const message = await host.bootOutcome;
  if (message.type !== HOST_READY) {
    throw new Error(`expected ready, got ${message.type}: ${host.output()}`);
  }
  return message;
}

function askParentPort(
  host: RunningHost,
  { type, terminalId }: { type: string; terminalId: string },
): Promise<unknown> {
  return new Promise((resolve) => {
    const listener = (message: unknown): void => {
      if (
        Reflect.get(Object(message), "type") === type &&
        Reflect.get(Object(message), "terminalId") === terminalId
      ) {
        host.child.off("message", listener);
        resolve(Reflect.get(Object(message), "code"));
      }
    };
    host.child.on("message", listener);
    host.child.send({ type, terminalId });
  });
}

async function timeToExit(host: RunningHost): Promise<Exit & { ms: number }> {
  const startedAt = performance.now();
  const exit = await host.exited;
  return { ...exit, ms: performance.now() - startedAt };
}

describe("host process lifecycle", () => {
  beforeEach(() => {
    directory = mkdtempSync(join(tmpdir(), "verdikt-host-lifecycle-"));
    hosts = [];
    orphans = [];
  });

  afterEach(() => {
    for (const child of hosts) {
      if (child.exitCode === null && child.signalCode === null) {
        child.kill("SIGKILL");
      }
    }
    for (const pid of orphans) {
      if (isAlive(pid)) {
        process.kill(pid, "SIGKILL");
      }
    }
    rmSync(directory, { recursive: true, force: true });
  });

  it(
    "logs where its compile cache lives once its logger is ready",
    async () => {
      const host = startHost({});

      await waitForReady(host);

      expect(logLines(host)).toContainEqual(
        expect.objectContaining({
          level: "info",
          msg: "compile cache",
          status: "ENABLED",
          directory: expect.stringContaining("compile-cache"),
        }),
      );
      host.child.kill("SIGTERM");
      await host.exited;
    },
    TEST_TIMEOUT_MS,
  );

  it(
    "boots and stops cleanly with a fake team catalog of 5000 cards",
    async () => {
      const host = startHost({ VERDIKT_FAKE_TEAM: "5000" });

      await waitForReady(host);

      host.child.kill("SIGTERM");
      expect(await host.exited).toEqual({ code: 0, signal: null });
    },
    TEST_TIMEOUT_MS,
  );

  it(
    "touches no colleague document on the disk at boot, before anything asks for one",
    async () => {
      const legacyFolder = join(directory, "member-documents");
      mkdirSync(legacyFolder);
      writeFileSync(join(legacyFolder, "plan.md"), "# Plan\n");
      const host = startHost({});

      await waitForReady(host);
      await new Promise((resolve) => setTimeout(resolve, 500));

      expect(existsSync(join(legacyFolder, "plan.md"))).toBe(true);
      expect(existsSync(join(directory, "shared-documents"))).toBe(false);
      host.child.kill("SIGTERM");
      expect(await host.exited).toEqual({ code: 0, signal: null });
    },
    TEST_TIMEOUT_MS,
  );

  it(
    "still boots when its compile cache cannot be enabled, and warns with Node's message",
    async () => {
      const blocked = join(directory, "not-a-directory");
      writeFileSync(blocked, "");
      const host = startHost({
        [HOST_ENV.compileCacheDir]: join(blocked, "compile-cache"),
      });

      await waitForReady(host);

      expect(logLines(host)).toContainEqual(
        expect.objectContaining({
          level: "warn",
          msg: "compile cache could not be enabled, the host starts slower",
          status: "FAILED",
          message: expect.any(String),
        }),
      );
      host.child.kill("SIGTERM");
      await host.exited;
    },
    TEST_TIMEOUT_MS,
  );

  it(
    "reports ready with its boot time and pid",
    async () => {
      const host = startHost({});

      const ready = await waitForReady(host);

      expect(ready.bootMs).toBeGreaterThan(0);
      expect(ready.pid).toBe(host.child.pid);
      host.child.kill("SIGTERM");
      await host.exited;
    },
    TEST_TIMEOUT_MS,
  );

  it(
    "announces the themes and the shortcuts to its parent right after it is ready, System with Light and Dark, and none changed on a new database",
    async () => {
      const host = startHost({});
      await waitForReady(host);

      await expect
        .poll(() => host.messages)
        .toContainEqual({
          type: HOST_THEME,
          theme: { mode: "system", lightTheme: "light", darkTheme: "dark" },
        });
      await expect
        .poll(() => outcomes(host).toSorted())
        .toEqual([HOST_READY, HOST_SHORTCUT_CHANGES, HOST_THEME]);
      host.child.kill("SIGTERM");
      await host.exited;
    },
    TEST_TIMEOUT_MS,
  );

  it(
    "announces the mode, the themes and the shortcuts stored in its database",
    async () => {
      const file = new Database(join(directory, "app.db"));
      const now = new Date().toISOString();
      file.exec(
        "create table kysely_migration (name varchar(255) not null primary key, timestamp varchar(255) not null)",
      );
      file
        .prepare("insert into kysely_migration (name, timestamp) values (?, ?)")
        .run("0001-create-preference", now);
      file.exec(
        "create table preference (name text primary key not null, value text not null, created_at text not null, updated_at text not null)",
      );
      file
        .prepare(
          "insert into preference (name, value, created_at, updated_at) values (?, ?, ?, ?)",
        )
        .run("theme", '{"v":1,"value":"dark"}', now, now);
      file
        .prepare(
          "insert into preference (name, value, created_at, updated_at) values (?, ?, ?, ?)",
        )
        .run("darkTheme", '{"v":1,"value":"nord"}', now, now);
      file
        .prepare(
          "insert into preference (name, value, created_at, updated_at) values (?, ?, ?, ?)",
        )
        .run("shortcuts", '{"v":1,"value":{"darwin":{"find":[]}}}', now, now);
      file.close();
      const host = startHost({});
      await waitForReady(host);

      await expect
        .poll(() => host.messages)
        .toContainEqual({
          type: HOST_THEME,
          theme: { mode: "dark", lightTheme: "light", darkTheme: "nord" },
        });
      await expect
        .poll(() => host.messages)
        .toContainEqual({
          type: HOST_SHORTCUT_CHANGES,
          changes: { darwin: { find: [] } },
        });
      host.child.kill("SIGTERM");
      await host.exited;
    },
    TEST_TIMEOUT_MS,
  );

  it(
    "stays up and says so when its theme and its shortcuts cannot be read",
    async () => {
      const file = new Database(join(directory, "app.db"));
      file.exec(
        "create table kysely_migration (name varchar(255) not null primary key, timestamp varchar(255) not null)",
      );
      const applied = file.prepare(
        "insert into kysely_migration (name, timestamp) values (?, ?)",
      );
      for (const name of Object.keys(sqliteMigrations)) {
        applied.run(name, new Date().toISOString());
      }
      file.close();
      const host = startHost({});
      await waitForReady(host);

      await expect
        .poll(() => host.output())
        .toContain("the theme could not be announced");
      await expect
        .poll(() => host.output())
        .toContain("the shortcuts could not be announced");
      host.child.kill("SIGTERM");
      const exit = await host.exited;

      expect(exit).toEqual({ code: 0, signal: null });
      expect(outcomes(host)).toEqual([HOST_READY]);
    },
    TEST_TIMEOUT_MS,
  );

  it(
    "closes a pty channel it has no pty process to link to",
    async () => {
      const host = startHost({ [HOST_ENV.adapters]: "fake" }, [
        "--import",
        electronParentPort,
      ]);
      await waitForReady(host);
      const closed = new Promise<void>((resolve) => {
        host.child.on("message", (message) => {
          if (
            Reflect.get(Object(message), "type") === PARENT_PORT_CHANNEL_CLOSED
          )
            resolve();
        });
      });

      host.child.send({
        type: PARENT_PORT_SEND_CHANNEL,
        channelType: HOST_PTY_CHANNEL,
        closeOwnEnd: false,
      });

      await expect(closed).resolves.toBeUndefined();
      host.child.kill("SIGTERM");
      await host.exited;
    },
    TEST_TIMEOUT_MS,
  );

  it(
    "stops gracefully on SIGTERM and closes the database",
    async () => {
      const host = startHost({});
      await waitForReady(host);

      host.child.kill("SIGTERM");
      const exit = await timeToExit(host);

      expect(exit).toMatchObject({ code: 0, signal: null });
      expect(host.output()).toContain("database connections closed");
    },
    TEST_TIMEOUT_MS,
  );

  it(
    "stops gracefully on a shutdown message",
    async () => {
      const host = startHost({});
      await waitForReady(host);

      host.child.send({ type: HOST_SHUTDOWN });
      const exit = await timeToExit(host);

      expect(exit).toMatchObject({ code: 0, signal: null });
      expect(host.output()).toContain("database connections closed");
    },
    TEST_TIMEOUT_MS,
  );

  it(
    "closes every terminal when the page is gone, and keeps running",
    async () => {
      const host = startHost({ [HOST_ENV.adapters]: "fake" }, [
        "--import",
        electronParentPort,
      ]);
      await waitForReady(host);
      const terminalId = "0190a3c2-7b1e-7c00-8000-000000000001";
      expect(
        await askParentPort(host, {
          type: PARENT_PORT_OPEN_TERMINAL,
          terminalId,
        }),
      ).toBeNull();
      expect(
        await askParentPort(host, {
          type: PARENT_PORT_RESIZE_TERMINAL,
          terminalId,
        }),
      ).toBeNull();

      host.child.send({
        type: PARENT_PORT_SEND_CHANNEL,
        channelType: HOST_PAGE_GONE,
        closeOwnEnd: true,
      });

      await expect
        .poll(() =>
          askParentPort(host, {
            type: PARENT_PORT_RESIZE_TERMINAL,
            terminalId,
          }),
        )
        .toBe("GENERIC.ARGUMENT_INVALID");
      expect(logLines(host).map((line) => line.msg)).toContain(
        "page gone, closing every terminal but those of running flow steps",
      );
      expect(host.child.exitCode).toBeNull();
      host.child.kill("SIGTERM");
      expect(await timeToExit(host)).toMatchObject({ code: 0, signal: null });
    },
    TEST_TIMEOUT_MS,
  );

  it(
    "wakes its sync engine when the parent asks, and keeps running",
    async () => {
      const host = startHost({ [HOST_ENV.adapters]: "fake" }, [
        "--import",
        electronParentPort,
      ]);
      await waitForReady(host);

      host.child.send({
        type: PARENT_PORT_SEND_CHANNEL,
        channelType: HOST_WAKE,
        closeOwnEnd: true,
      });
      await new Promise((resolve) => setTimeout(resolve, 200));

      expect(host.child.exitCode).toBeNull();
      expect(logLines(host).map((line) => line.msg)).not.toContain(
        "the sync engine could not be woken",
      );
      host.child.kill("SIGTERM");
      expect(await timeToExit(host)).toMatchObject({ code: 0, signal: null });
    },
    TEST_TIMEOUT_MS,
  );

  it(
    "ignores a page gone before it is ready, and boots and serves terminals",
    async () => {
      const host = startHost(
        {
          [HOST_ENV.adapters]: "fake",
          [PARENT_PORT_EARLY_MESSAGE]: HOST_PAGE_GONE,
        },
        ["--import", electronParentPort],
      );

      await waitForReady(host);
      const terminalId = "0190a3c2-7b1e-7c00-8000-000000000002";

      expect(
        await askParentPort(host, {
          type: PARENT_PORT_OPEN_TERMINAL,
          terminalId,
        }),
      ).toBeNull();
      await new Promise((resolve) => setTimeout(resolve, 200));
      expect(
        await askParentPort(host, {
          type: PARENT_PORT_RESIZE_TERMINAL,
          terminalId,
        }),
      ).toBeNull();
      expect(logLines(host).map((line) => line.msg)).not.toContain(
        "page gone, closing every terminal but those of running flow steps",
      );
      expect(host.child.exitCode).toBeNull();
      host.child.kill("SIGTERM");
      expect(await timeToExit(host)).toMatchObject({ code: 0, signal: null });
    },
    TEST_TIMEOUT_MS,
  );

  it(
    "stops gracefully when its parent is killed",
    async () => {
      const orphaned = startHostUnderIntermediateParent();
      const hostPid = await orphaned.hostPid;

      orphaned.parent.kill("SIGKILL");
      await waitUntilGone(hostPid);

      await expect
        .poll(() => orphaned.output())
        .toContain("database connections closed");
    },
    TEST_TIMEOUT_MS,
  );

  it(
    "honours a shutdown requested before boot finishes",
    async () => {
      const host = startHost({});

      host.child.send({ type: HOST_SHUTDOWN });
      const exit = await host.exited;

      expect(exit).toEqual({ code: 0, signal: null });
      await expect
        .poll(() => outcomes(host).toSorted())
        .toEqual([HOST_READY, HOST_SHORTCUT_CHANGES, HOST_THEME]);
      expect(host.output()).toContain("database connections closed");
    },
    TEST_TIMEOUT_MS,
  );

  it(
    "reports a fatal boot error to the parent and exits with code 1",
    async () => {
      const host = startHost({ [HOST_ENV.adapters]: "mock" });

      const message = await host.bootOutcome;
      const exit = await host.exited;

      expect(message.type).toBe(HOST_FATAL);
      expect(message).toMatchObject({
        reason: HOST_FATAL_REASON.bootFailed,
        message: expect.stringContaining(HOST_ENV.adapters),
      });
      expect(exit).toEqual({ code: 1, signal: null });
      const failures = logLines(host).filter(
        (line) => line.level === "error" || line.level === "fatal",
      );
      expect(failures).toEqual([
        expect.objectContaining({
          level: "fatal",
          service: "host",
          msg: "host failed",
          reason: HOST_FATAL_REASON.bootFailed,
          err: expect.objectContaining({
            type: expect.stringMatching(/Error$/),
            message: expect.stringContaining(HOST_ENV.adapters),
          }),
        }),
      ]);
    },
    TEST_TIMEOUT_MS,
  );

  it(
    "writes every log line as JSON tagged with its service and the launch id",
    async () => {
      const runId = "3f1c2e4a-7b9d-4c1e-9a2b-5d6e7f8a9b0c";
      const host = startHost({ [HOST_ENV.runId]: runId });
      await waitForReady(host);

      host.child.kill("SIGTERM");
      await host.exited;

      const lines = logLines(host);
      expect(lines.length).toBeGreaterThan(0);
      for (const line of lines) {
        expect(line).toMatchObject({
          service: "host",
          run: runId,
          level: expect.any(String),
          time: expect.any(String),
          msg: expect.any(String),
        });
      }
      expect(lines).toContainEqual(
        expect.objectContaining({ msg: "database connections closed" }),
      );
    },
    TEST_TIMEOUT_MS,
  );

  it(
    "leaves the launch id out of its log lines when none is given",
    async () => {
      const host = startHost({
        [HOST_ENV.adapters]: "mock",
        [HOST_ENV.runId]: "",
      });

      await host.exited;

      const lines = logLines(host);
      expect(lines.length).toBeGreaterThan(0);
      for (const line of lines) {
        expect(line).toHaveProperty("service", "host");
        expect(line).not.toHaveProperty("run");
      }
    },
    TEST_TIMEOUT_MS,
  );

  it(
    "ignores the test agents variable when the seam is absent, as in a release",
    async () => {
      const host = startHost({ [HOST_ENV.testAgents]: "[]" }, ABSENT_SEAM);
      await waitForReady(host);
      await new Promise((resolve) => setTimeout(resolve, 500));

      host.child.kill("SIGTERM");
      const exit = await host.exited;

      expect(exit).toEqual({ code: 0, signal: null });
      await expect
        .poll(() => outcomes(host).toSorted())
        .toEqual([HOST_READY, HOST_SHORTCUT_CHANGES, HOST_THEME]);
    },
    TEST_TIMEOUT_MS,
  );

  it(
    "reports as fatal a test agents seam that is there but fails to load",
    async () => {
      const host = startHost({ [HOST_ENV.testAgents]: "[]" }, BROKEN_SEAM);

      const exit = await host.exited;

      expect(exit).toEqual({ code: 1, signal: null });
      expect(host.messages.at(-1)).toMatchObject({
        type: HOST_FATAL,
        message: expect.stringContaining("seam failed to load"),
      });
    },
    TEST_TIMEOUT_MS,
  );

  it(
    "reports a database a newer version wrote as its own fatal reason",
    async () => {
      const newer = `${Object.keys(sqliteMigrations).toSorted().at(-1) ?? "0000"}-from-the-future`;
      const file = new Database(join(directory, "app.db"));
      file.exec(
        "create table kysely_migration (name varchar(255) not null primary key, timestamp varchar(255) not null)",
      );
      file
        .prepare("insert into kysely_migration (name, timestamp) values (?, ?)")
        .run(newer, new Date().toISOString());
      file.close();
      const host = startHost({});

      const message = await host.bootOutcome;
      const exit = await host.exited;

      expect(message).toMatchObject({
        type: HOST_FATAL,
        reason: HOST_FATAL_REASON.databaseFromNewerVersion,
        message: expect.stringContaining(newer),
      });
      expect(exit).toEqual({ code: 1, signal: null });
    },
    TEST_TIMEOUT_MS,
  );

  it(
    "keeps running, and says so in its log, when its parent answers a secret request no one made",
    async () => {
      const host = startHost({});
      await waitForReady(host);

      host.child.send({
        type: HOST_SECRET_ANSWER,
        id: "no-such-request",
        text: "c2VhbGVk",
      });

      await expect
        .poll(() => logLines(host).map((line) => line.msg))
        .toContain("the parent answered a secret request no one waits for");
      expect(host.output()).not.toContain("c2VhbGVk");
      expect(host.child.exitCode).toBeNull();
      host.child.kill("SIGTERM");
      await expect(host.exited).resolves.toEqual({ code: 0, signal: null });
    },
    TEST_TIMEOUT_MS,
  );

  it(
    "reports a disk without room to migrate as its own fatal reason, and leaves the file as it was",
    async () => {
      const noRoom = fileURLToPath(
        new URL("../test/no-room-on-disk.mts", import.meta.url),
      );
      const filename = join(directory, "app.db");
      const file = new Database(filename);
      file.exec(
        "create table kysely_migration (name varchar(255) not null primary key, timestamp varchar(255) not null); create table preference (name text primary key not null, value text not null, created_at text not null, updated_at text not null)",
      );
      file
        .prepare("insert into kysely_migration (name, timestamp) values (?, ?)")
        .run("0001-create-preference", new Date().toISOString());
      file.close();
      const host = startHost({}, ["--import", noRoom]);

      const message = await host.bootOutcome;
      const exit = await host.exited;

      expect(message).toMatchObject({
        type: HOST_FATAL,
        reason: HOST_FATAL_REASON.diskFull,
      });
      expect(exit).toEqual({ code: 1, signal: null });
      const after = new Database(filename, { readonly: true });
      expect(after.prepare("select name from kysely_migration").all()).toEqual([
        { name: "0001-create-preference" },
      ]);
      after.close();
    },
    TEST_TIMEOUT_MS,
  );

  it(
    "reports a disk that fills up while it migrates as its own fatal reason, and leaves the file as it was",
    async () => {
      const fullDatabase = fileURLToPath(
        new URL("../test/full-database.mts", import.meta.url),
      );
      const filename = join(directory, "app.db");
      const file = new Database(filename);
      file.exec(
        "create table kysely_migration (name varchar(255) not null primary key, timestamp varchar(255) not null); create table preference (name text primary key not null, value text not null, created_at text not null, updated_at text not null)",
      );
      file
        .prepare("insert into kysely_migration (name, timestamp) values (?, ?)")
        .run("0001-create-preference", new Date().toISOString());
      file.close();
      const host = startHost({}, ["--import", fullDatabase]);

      const message = await host.bootOutcome;
      const exit = await host.exited;

      expect(message).toMatchObject({
        type: HOST_FATAL,
        reason: HOST_FATAL_REASON.diskFull,
      });
      expect(exit).toEqual({ code: 1, signal: null });
      const after = new Database(filename, { readonly: true });
      expect(after.prepare("select name from kysely_migration").all()).toEqual([
        { name: "0001-create-preference" },
      ]);
      after.close();
    },
    TEST_TIMEOUT_MS,
  );

  it(
    "exits with code 1 when the graceful stop hangs past its deadline",
    async () => {
      const hangingClose = fileURLToPath(
        new URL("../test/hanging-close.mts", import.meta.url),
      );
      const host = startHost({}, ["--import", hangingClose]);
      await waitForReady(host);

      host.child.kill("SIGTERM");
      const exit = await timeToExit(host);

      expect(exit).toMatchObject({ code: 1, signal: null });
      expect(exit.ms).toBeGreaterThanOrEqual(SHUTDOWN_TIMEOUT_MS - 200);
      expect(exit.ms).toBeLessThan(EXIT_AT_MOST_MS);
    },
    TEST_TIMEOUT_MS,
  );
});
