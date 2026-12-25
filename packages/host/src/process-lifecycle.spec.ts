import type { ChildProcess } from "node:child_process";
import { execFileSync, fork } from "node:child_process";
import {
  existsSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir, uptime } from "node:os";
import { join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { fileURLToPath } from "node:url";

import {
  HOST_ENV,
  HOST_READY,
  isHostToParentMessage,
} from "@repo/host/host-protocol";
import {
  alive,
  fakeAgent,
  hardKill,
  HOST_EXEC_ARGV,
  hostEnv,
  registeredPids,
  reportedAgents,
  requirePid,
  requireWatchdog,
  watchdogOf,
} from "@repo/host/test/process-probe";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const packageRoot = fileURLToPath(new URL("..", import.meta.url));
const entry = fileURLToPath(new URL("entry.ts", import.meta.url));

const TEST_TIMEOUT_MS = 40_000;
const GONE_TIMEOUT_MS = 8000;
const SEEN_TIMEOUT_MS = 8000;
const FREEZE_MS = 4000;
const REAP_UNDER_WAY_MS = 700;
const HANGUP_MS = 1500;
const GRACE_MS = 5000;
const KILLED_TIMEOUT_MS = HANGUP_MS + GRACE_MS + GONE_TIMEOUT_MS;
const ALL_CASES = [
  "normal",
  "group",
  "detached",
  "detached-apple",
  "stubborn",
  "double-fork",
];
const EXPECTED_NAMES = [
  "agent",
  "normal",
  "leaf-group",
  "leaf-detached",
  "detached-apple",
  "leaf-stubborn",
  "leaf-double-forked",
];

type Host = { child: ChildProcess; stdout: () => string; ready: Promise<void> };

let directory: string;
let stateFile: string;
let hosts: ChildProcess[];
let extra: number[];

function startHost(cases: string[] | null, scripts: string[] = []): Host {
  const agents = [
    ...(cases === null
      ? []
      : [
          {
            command: process.execPath,
            args: [fakeAgent, "agent", stateFile, ...cases],
            cwd: directory,
          },
        ]),
    ...scripts.map((script) => ({
      command: "/bin/sh",
      args: ["-c", script],
      cwd: directory,
    })),
  ];
  const child = fork(entry, [], {
    cwd: packageRoot,
    execArgv: [...HOST_EXEC_ARGV],
    env: {
      ...hostEnv(directory),
      [HOST_ENV.testAgents]: JSON.stringify(agents),
    },
    stdio: ["ignore", "pipe", "pipe", "ipc"],
  });
  hosts.push(child);
  const chunks: string[] = [];
  child.stdout?.on("data", (chunk: Buffer) => chunks.push(chunk.toString()));
  child.stderr?.on("data", (chunk: Buffer) => chunks.push(chunk.toString()));
  const ready = new Promise<void>((resolve, reject) => {
    child.on("message", (message) => {
      if (isHostToParentMessage(message) && message.type === HOST_READY)
        resolve();
    });
    child.once("exit", () => {
      reject(new Error(`host exited before ready: ${chunks.join("")}`));
    });
  });
  return { child, ready, stdout: () => chunks.join("") };
}

async function startedAgents(host: Host): Promise<number[]> {
  await host.ready;
  await vi.waitFor(
    () => {
      const seen = reportedAgents(stateFile);
      const names = seen.map((entry_) => entry_.name);
      expect(names).toEqual(expect.arrayContaining(EXPECTED_NAMES));
      const pids = seen.map((entry_) => entry_.pid);
      expect(registeredPids(directory)).toEqual(expect.arrayContaining(pids));
    },
    { timeout: SEEN_TIMEOUT_MS, interval: 100 },
  );
  return reportedAgents(stateFile).map((entry_) => entry_.pid);
}

function orphan({
  command,
  cwd,
  env,
}: {
  command: string;
  cwd: string;
  env: Record<string, string>;
}): number {
  const args =
    command === process.execPath
      ? ["-e", "setInterval(() => {}, 1000)"]
      : ["3600"];
  const launcher = `const c = require("node:child_process").spawn(${JSON.stringify(command)}, ${JSON.stringify(args)}, { detached: true, stdio: "ignore" }); c.unref(); console.log(c.pid);`;
  const output = execFileSync(process.execPath, ["-e", launcher], {
    cwd,
    env,
    encoding: "utf8",
  });
  return Number(output.trim());
}

function leavesATrappedChild({
  traps,
  body,
  pidFile,
}: {
  traps: string;
  body: string;
  pidFile: string;
}): string {
  const ready = `${pidFile}.ready`;
  return `(${traps}; : > ${ready}; ${body}) & child=$!; until [ -e ${ready} ]; do /bin/sleep 0.02; done; echo $child > ${pidFile}; exit 0`;
}

async function expectGone(pids: readonly number[]): Promise<void> {
  await vi.waitFor(() => expect(alive(pids)).toEqual([]), {
    timeout: GONE_TIMEOUT_MS,
    interval: 100,
  });
}

function exited(child: ChildProcess): Promise<void> {
  return child.exitCode !== null || child.signalCode !== null
    ? Promise.resolve()
    : new Promise((resolve) => {
        child.once("exit", () => {
          resolve();
        });
      });
}

describe("the process module in a real host", () => {
  beforeEach(() => {
    directory = realpathSync(mkdtempSync(join(tmpdir(), "verdikt-process-")));
    stateFile = join(directory, "agents.jsonl");
    hosts = [];
    extra = [];
  });

  afterEach(async () => {
    for (const child of hosts) child.kill("SIGKILL");
    await Promise.all(hosts.map(exited));
    hardKill([
      ...reportedAgents(stateFile).map((entry_) => entry_.pid),
      ...extra,
    ]);
    rmSync(directory, { recursive: true, force: true });
  });

  it(
    "kills every kind of child when the host is killed, and the watchdog leaves",
    async () => {
      const host = startHost(ALL_CASES);
      const pids = await startedAgents(host);
      const watchdog = requireWatchdog(requirePid(host.child));
      expect(alive(pids)).toEqual(pids);

      host.child.kill("SIGKILL");

      await expectGone([...pids, watchdog]);
    },
    TEST_TIMEOUT_MS,
  );

  it(
    "kills every kind of child on a normal stop, and empties the registry",
    async () => {
      const host = startHost(ALL_CASES);
      const pids = await startedAgents(host);
      const watchdog = requireWatchdog(requirePid(host.child));

      host.child.kill("SIGTERM");
      await exited(host.child);

      expect(host.child.exitCode).toBe(0);
      expect(alive(pids)).toEqual([]);
      expect(registeredPids(directory)).toEqual([]);
      await expectGone([watchdog]);
    },
    TEST_TIMEOUT_MS,
  );

  it(
    "loses nothing when the watchdog is killed: a new one takes over",
    async () => {
      const host = startHost(ALL_CASES);
      const pids = await startedAgents(host);
      const hostPid = requirePid(host.child);
      const first = requireWatchdog(hostPid);

      process.kill(first, "SIGKILL");

      await vi.waitFor(
        () => {
          const next = watchdogOf(hostPid);
          expect(next).not.toBeNull();
          expect(next).not.toBe(first);
        },
        { timeout: GONE_TIMEOUT_MS, interval: 100 },
      );
      expect(alive(pids)).toEqual(pids);
      await sleep(300);

      host.child.kill("SIGKILL");

      await expectGone(pids);
    },
    TEST_TIMEOUT_MS,
  );

  it(
    "cleans up at the next start when the host and the watchdog both die",
    async () => {
      const host = startHost(ALL_CASES);
      const pids = await startedAgents(host);
      const watchdog = requireWatchdog(requirePid(host.child));

      process.kill(watchdog, "SIGKILL");
      host.child.kill("SIGKILL");
      await exited(host.child);
      expect(alive(pids).length).toBeGreaterThan(0);

      const next = startHost(null);
      await next.ready;

      await expectGone(pids);
      await vi.waitFor(() => expect(registeredPids(directory)).toEqual([]), {
        timeout: GONE_TIMEOUT_MS,
        interval: 100,
      });
    },
    TEST_TIMEOUT_MS,
  );

  it(
    "kills a background child of a script that exited before any scan",
    async () => {
      const pidFile = join(directory, "background");
      const host = startHost(null, [
        `/bin/sleep 3600 & echo $! > ${pidFile}; exit 0`,
      ]);
      await host.ready;
      await vi.waitFor(() => expect(existsSync(pidFile)).toBe(true), {
        timeout: SEEN_TIMEOUT_MS,
        interval: 50,
      });
      const pid = Number(readFileSync(pidFile, "utf8").trim());
      extra = [pid];

      await expectGone([pid]);
    },
    TEST_TIMEOUT_MS,
  );

  it(
    "exits cleanly when stopped during a longer reap, and the watchdog ends what ignores SIGTERM",
    async () => {
      const pidFile = join(directory, "stubborn");
      const host = startHost(null, [
        leavesATrappedChild({
          traps: "trap '' HUP TERM",
          body: "exec /bin/sleep 25",
          pidFile,
        }),
      ]);
      await host.ready;
      await vi.waitFor(() => expect(existsSync(pidFile)).toBe(true), {
        timeout: SEEN_TIMEOUT_MS,
        interval: 50,
      });
      const pid = Number(readFileSync(pidFile, "utf8").trim());
      extra = [pid];
      await sleep(REAP_UNDER_WAY_MS);
      expect(alive([pid])).toEqual([pid]);
      const code = new Promise<number | null>((resolve) => {
        host.child.once("exit", resolve);
      });

      host.child.kill("SIGTERM");

      await expect(code).resolves.toBe(0);
      await expectGone([pid]);
    },
    TEST_TIMEOUT_MS,
  );

  it(
    "hangs up what a session left, which ends on the hang-up before any SIGTERM",
    async () => {
      const pidFile = join(directory, "obeys");
      const hungUp = join(directory, "hung-up");
      const host = startHost(null, [
        leavesATrappedChild({
          traps: `trap 'echo hangup > ${hungUp}; exit 0' HUP; trap '' TERM`,
          body: "while :; do /bin/sleep 1; done",
          pidFile,
        }),
      ]);
      await host.ready;
      await vi.waitFor(() => expect(existsSync(pidFile)).toBe(true), {
        timeout: SEEN_TIMEOUT_MS,
        interval: 50,
      });
      const pid = Number(readFileSync(pidFile, "utf8").trim());
      extra = [pid];

      await expectGone([pid]);

      expect(readFileSync(hungUp, "utf8").trim()).toBe("hangup");
    },
    TEST_TIMEOUT_MS,
  );

  it(
    "kills what a session left that ignores the hang-up and SIGTERM",
    async () => {
      const pidFile = join(directory, "deaf");
      const host = startHost(null, [
        leavesATrappedChild({
          traps: "trap '' HUP TERM",
          body: "exec /bin/sleep 3600",
          pidFile,
        }),
      ]);
      await host.ready;
      await vi.waitFor(() => expect(existsSync(pidFile)).toBe(true), {
        timeout: SEEN_TIMEOUT_MS,
        interval: 50,
      });
      const pid = Number(readFileSync(pidFile, "utf8").trim());
      extra = [pid];

      await sleep(HANGUP_MS + 500);
      expect(alive([pid])).toEqual([pid]);

      await vi.waitFor(() => expect(alive([pid])).toEqual([]), {
        timeout: KILLED_TIMEOUT_MS,
        interval: 100,
      });
    },
    TEST_TIMEOUT_MS,
  );

  it(
    "at start, kills what carries the marker of an intent the last host wrote before its spawn",
    async () => {
      const id = "11111111-2222-4333-8444-888888888888";
      const marked = orphan({
        command: process.execPath,
        cwd: directory,
        env: { VERDIKT_PROCESS_ID: id },
      });
      const other = orphan({
        command: process.execPath,
        cwd: directory,
        env: { VERDIKT_PROCESS_ID: "another-process" },
      });
      extra = [marked, other];
      writeFileSync(
        join(directory, "processes.json"),
        JSON.stringify({
          version: 1,
          bootTimeSeconds: Math.round(Date.now() / 1000 - uptime()),
          processes: [],
          intents: [
            { id, owner: { kind: "session", id: "old" }, cwd: directory },
          ],
          suspects: [],
        }),
      );

      const host = startHost(null);
      await host.ready;

      await expectGone([marked]);
      expect(alive([other])).toEqual([other]);
    },
    TEST_TIMEOUT_MS,
  );

  it(
    "does nothing while the host is frozen",
    async () => {
      const host = startHost(ALL_CASES);
      const pids = await startedAgents(host);
      const hostPid = requirePid(host.child);
      const watchdog = requireWatchdog(hostPid);

      process.kill(hostPid, "SIGSTOP");
      await sleep(FREEZE_MS);

      expect(alive([...pids, watchdog])).toEqual([...pids, watchdog]);

      process.kill(hostPid, "SIGCONT");
      await sleep(1500);

      expect(alive([...pids, watchdog])).toEqual([...pids, watchdog]);
    },
    TEST_TIMEOUT_MS,
  );

  it(
    "at start, kills the proven escapee, flags the unproven one and spares the rest",
    async () => {
      const id = "11111111-2222-4333-8444-555555555555";
      const now = Math.floor(Date.now() / 1000);
      const proven = orphan({
        command: process.execPath,
        cwd: directory,
        env: { VERDIKT_PROCESS_ID: id },
      });
      const otherMarker = orphan({
        command: process.execPath,
        cwd: tmpdir(),
        env: { VERDIKT_PROCESS_ID: "another-process" },
      });
      const unproven = orphan({
        command: "/bin/sleep",
        cwd: directory,
        env: {},
      });
      const elsewhere = orphan({
        command: "/bin/sleep",
        cwd: tmpdir(),
        env: {},
      });
      const pids = [proven, otherMarker, unproven, elsewhere];
      extra = pids;
      writeFileSync(
        join(directory, "processes.json"),
        JSON.stringify({
          version: 1,
          bootTimeSeconds: Math.round(now - uptime()),
          processes: [
            {
              id,
              owner: { kind: "session", id: "old" },
              cwd: directory,
              tree: {
                root: { pid: 999_998, startedAtSeconds: now - 5 },
                members: [],
              },
            },
          ],
          suspects: [],
        }),
      );

      const host = startHost(null);
      await host.ready;
      await expectGone([proven]);

      await vi.waitFor(
        () => expect(host.stdout()).toContain("orphan process suspected"),
        {
          timeout: GONE_TIMEOUT_MS,
          interval: 100,
        },
      );
      expect(alive(pids)).toEqual([otherMarker, unproven, elsewhere]);
      const line = host
        .stdout()
        .split("\n")
        .find((text) => text.includes("orphan process suspected"));
      expect(line).toContain(`"pid":${String(unproven)}`);
      expect(line).toContain(directory);

      host.child.kill("SIGTERM");
      await exited(host.child);

      const again = startHost(null);
      await again.ready;
      await vi.waitFor(
        () => expect(again.stdout()).toContain("orphan process still running"),
        {
          timeout: GONE_TIMEOUT_MS,
          interval: 100,
        },
      );
      expect(again.stdout()).not.toContain("orphan process suspected");
      expect(alive(pids)).toEqual([otherMarker, unproven, elsewhere]);
    },
    TEST_TIMEOUT_MS,
  );
});
