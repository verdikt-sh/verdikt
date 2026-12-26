import { execFileSync } from "node:child_process";
import {
  appendFileSync,
  existsSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";

type Running = { pid: number; pgid: number; start: string; command: string };

type Launch = { pgid: number; start: string };

const LOG_VARIABLE = "VERDIKT_E2E_LAUNCH_LOG";
const POLL_MS = 100;
const GONE_TIMEOUT_MS = 5_000;
const PS_TIMEOUT_MS = 30_000;
const PS_MAX_BYTES = 64 * 1024 * 1024;

function processTable(): Running[] {
  const output = execFileSync(
    "ps",
    ["-A", "-o", "pid=,pgid=,stat=,lstart=,command="],
    {
      encoding: "utf8",
      env: { ...process.env, LC_ALL: "C" },
      timeout: PS_TIMEOUT_MS,
      maxBuffer: PS_MAX_BYTES,
    },
  );
  return output.split("\n").flatMap((line) => {
    const match =
      /^\s*(\d+)\s+(\d+)\s+(\S+)\s+(\w{3} \w{3} [ \d]\d \d\d:\d\d:\d\d \d{4})\s+(.*)$/.exec(
        line,
      );
    if (match === null || match[3]?.startsWith("Z")) return [];
    return [
      {
        pid: Number(match[1]),
        pgid: Number(match[2]),
        start: match[4] ?? "",
        command: match[5] ?? "",
      },
    ];
  });
}

function launches(): Launch[] {
  const file = process.env[LOG_VARIABLE];
  if (file === undefined || !existsSync(file)) return [];
  return readFileSync(file, "utf8")
    .split("\n")
    .flatMap((line) => {
      const [pgid, start] = line.split("\t");
      return pgid && start ? [{ pgid: Number(pgid), start }] : [];
    });
}

function membersOf(launch: Launch, table: Running[]): Running[] {
  const leader = table.find((entry) => entry.pid === launch.pgid);
  if (leader !== undefined && leader.start !== launch.start) return [];
  return table.filter((entry) => entry.pgid === launch.pgid);
}

export function startLaunchLog(): void {
  const file = join(
    mkdtempSync(join(tmpdir(), "verdikt-e2e-launches-")),
    "log",
  );
  writeFileSync(file, "");
  process.env[LOG_VARIABLE] = file;
}

export function recordLaunch(pid: number): void {
  const file = process.env[LOG_VARIABLE];
  const start = processTable().find((entry) => entry.pid === pid)?.start;
  if (file !== undefined && start !== undefined) {
    appendFileSync(file, `${pid}\t${start}\n`);
  }
}

export async function killProcessGroup(pgid: number): Promise<void> {
  try {
    process.kill(-pgid, "SIGKILL");
  } catch {
    return;
  }
  const deadline = Date.now() + GONE_TIMEOUT_MS;
  while (Date.now() < deadline) {
    if (!processTable().some((entry) => entry.pgid === pgid)) return;
    await sleep(POLL_MS);
  }
}

export async function killLeftovers(): Promise<Running[]> {
  const table = processTable();
  const recorded = launches();
  const leftovers = recorded.flatMap((launch) => membersOf(launch, table));
  for (const launch of recorded) {
    if (membersOf(launch, table).length > 0) {
      await killProcessGroup(launch.pgid);
    }
  }
  const file = process.env[LOG_VARIABLE];
  if (file !== undefined)
    rmSync(dirname(file), { recursive: true, force: true });
  return leftovers;
}
