import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

import { HOST_ENV } from "@repo/host/host-protocol";

type ProcessRow = { pid: number; ppid: number; command: string };
type ReportedAgent = { name: string; pid: number };
type ReportedArgv = { pid: number; args: string[]; cwd: string };

const ARGV_LINE = "argv";

function reportedLines(stateFile: string): unknown[] {
  if (!existsSync(stateFile)) return [];
  return readFileSync(stateFile, "utf8")
    .split("\n")
    .filter((line) => line !== "")
    .map((line): unknown => JSON.parse(line));
}

export const fakeAgent = fileURLToPath(
  new URL("fake-agent.mts", import.meta.url),
);

export const fakeCodexProgram = fileURLToPath(
  new URL("fake-codex.mts", import.meta.url),
);

export const fakeGrokProgram = fileURLToPath(
  new URL("fake-grok.mts", import.meta.url),
);

export const electronParentPort = fileURLToPath(
  new URL("electron-parent-port.mts", import.meta.url),
);

export const HOST_EXEC_ARGV: readonly string[] = [
  "--single-threaded",
  "--import",
  "tsx",
];

export const PARENT_PORT_SEND_CHANNEL = "test:send-channel";
export const PARENT_PORT_CHANNEL_CLOSED = "test:channel-closed";
export const PARENT_PORT_OPEN_TERMINAL = "test:open-terminal";
export const PARENT_PORT_RESIZE_TERMINAL = "test:resize-terminal";
export const PARENT_PORT_EARLY_MESSAGE = "TEST_PARENT_PORT_EARLY_MESSAGE";

export function hostEnv(directory: string): NodeJS.ProcessEnv {
  return {
    ...process.env,
    NODE_ENV: "production",
    [HOST_ENV.databasePath]: join(directory, "app.db"),
    [HOST_ENV.compileCacheDir]: join(directory, "compile-cache"),
    [HOST_ENV.adapters]: "native",
  };
}

const PS_TIMEOUT_MS = 5_000;

export function processTable(): ProcessRow[] {
  return execFileSync("/bin/ps", ["-A", "-o", "pid=,ppid=,stat=,command="], {
    encoding: "utf8",
    maxBuffer: 16 * 1024 * 1024,
    timeout: PS_TIMEOUT_MS,
  })
    .split("\n")
    .flatMap((line) => {
      const match = /^\s*(\d+)\s+(\d+)\s+(\S+)\s+(.*)$/.exec(line);
      if (match === null || match[3]?.startsWith("Z")) return [];
      return [
        {
          pid: Number(match[1]),
          ppid: Number(match[2]),
          command: match[4] ?? "",
        },
      ];
    });
}

export function alive(pids: readonly number[]): number[] {
  const running = new Set(processTable().map((row) => row.pid));
  return pids.filter((pid) => running.has(pid));
}

export function hardKill(pids: readonly number[]): void {
  for (const pid of alive(pids)) {
    try {
      process.kill(pid, "SIGKILL");
    } catch {
      continue;
    }
  }
}

export function requirePid(child: { pid?: number | undefined }): number {
  if (child.pid === undefined) {
    throw new Error("the process has no pid: it never started");
  }
  return child.pid;
}

export function watchdogOf(hostPid: number): number | null {
  return (
    processTable().find(
      (row) => row.ppid === hostPid && row.command.includes("watchdog"),
    )?.pid ?? null
  );
}

export function requireWatchdog(hostPid: number): number {
  const watchdog = watchdogOf(hostPid);
  if (watchdog === null) {
    throw new Error(`host ${String(hostPid)} has no watchdog running`);
  }
  return watchdog;
}

export function reportedAgents(stateFile: string): ReportedAgent[] {
  return reportedLines(stateFile)
    .map((parsed): ReportedAgent => ({
      name: String(Reflect.get(Object(parsed), "name")),
      pid: Number(Reflect.get(Object(parsed), "pid")),
    }))
    .filter((agent) => agent.name !== ARGV_LINE);
}

export function reportedArgv(stateFile: string): ReportedArgv[] {
  return reportedLines(stateFile)
    .filter((parsed) => Reflect.get(Object(parsed), "name") === ARGV_LINE)
    .map((parsed): ReportedArgv => {
      const args: unknown = Reflect.get(Object(parsed), "args");
      return {
        pid: Number(Reflect.get(Object(parsed), "pid")),
        args: Array.isArray(args) ? args.map(String) : [],
        cwd: String(Reflect.get(Object(parsed), "cwd")),
      };
    });
}

export function registeredPids(directory: string): number[] {
  const file = join(directory, "processes.json");
  if (!existsSync(file)) return [];
  const state: unknown = JSON.parse(readFileSync(file, "utf8"));
  const processes: unknown = Reflect.get(Object(state), "processes");
  if (!Array.isArray(processes)) return [];
  return processes.flatMap((entry: unknown) => {
    const tree: unknown = Reflect.get(Object(entry), "tree");
    const members: unknown = Reflect.get(Object(tree), "members");
    return [
      Reflect.get(Object(tree), "root"),
      ...(Array.isArray(members) ? members : []),
    ].map((identity: unknown) => Number(Reflect.get(Object(identity), "pid")));
  });
}
