import { spawn } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";

import { fieldOf, isObject } from "./json-fields.js";

const POLL_MS = 250;
const MAIN_LOG = "main.log";
const HOST_LOG = "host.log";
const LOG_TAIL_LINES = 60;

export const READY_SIGNS = [
  "host ready",
  "pty process ready",
  "gave the page a host port",
] as const;

export type StartCheckInput = {
  command: string;
  args?: readonly string[];
  env?: NodeJS.ProcessEnv;
  logs: string;
  readyWithinMs: number;
  stopWithinMs: number;
};

export type StartResult = { problem: string | null };

export function logsFolder({
  productName,
  platform,
  home = homedir(),
}: {
  productName: string;
  platform: NodeJS.Platform;
  home?: string;
}): string {
  return platform === "darwin"
    ? join(home, "Library", "Logs", productName)
    : join(home, ".config", productName, "logs");
}

function messageOf(line: string): string | null {
  try {
    const entry: unknown = JSON.parse(line);
    const message = isObject(entry) ? fieldOf(entry, "msg") : null;
    return typeof message === "string" ? message : null;
  } catch {
    return null;
  }
}

export function missingSigns(log: string): string[] {
  const messages = new Set(log.split("\n").map(messageOf));
  return READY_SIGNS.filter((sign) => !messages.has(sign));
}

function readLog(logs: string, name: string): string {
  const file = join(logs, name);
  return existsSync(file) ? readFileSync(file, "utf8") : "";
}

export function logTails(logs: string): string {
  return [MAIN_LOG, HOST_LOG]
    .map((name) => {
      const lines = readLog(logs, name).trimEnd().split("\n");
      return `--- ${name}\n${lines.slice(-LOG_TAIL_LINES).join("\n")}`;
    })
    .join("\n");
}

export async function checkStart({
  command,
  args = [],
  env = process.env,
  logs,
  readyWithinMs,
  stopWithinMs,
}: StartCheckInput): Promise<StartResult> {
  const child = spawn(command, [...args], { env, stdio: "inherit" });
  let ended: string | null = null;
  const exited = new Promise<void>((resolve) => {
    child.once("error", (error) => {
      ended = `did not start: ${error.message}`;
      resolve();
    });
    child.once("exit", (code, signal) => {
      ended ??= `ended on its own (${signal ?? `code ${String(code)}`})`;
      resolve();
    });
  });
  const hasEnded = (): string | null => ended;
  const deadline = Date.now() + readyWithinMs;
  let missing = missingSigns(readLog(logs, MAIN_LOG));
  while (missing.length > 0 && hasEnded() === null && Date.now() < deadline) {
    await sleep(POLL_MS);
    missing = missingSigns(readLog(logs, MAIN_LOG));
  }
  const early = hasEnded();
  if (early !== null) {
    return { problem: `the app ${early}` };
  }
  child.kill("SIGTERM");
  const stopped = await Promise.race([
    exited.then(() => true),
    sleep(stopWithinMs, false),
  ]);
  if (!stopped) child.kill("SIGKILL");
  if (missing.length > 0) {
    return {
      problem: `the app was not ready after ${String(readyWithinMs / 1000)} s: main.log never said ${missing.map((sign) => `"${sign}"`).join(", ")}`,
    };
  }
  return { problem: null };
}
