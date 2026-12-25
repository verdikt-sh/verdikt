import { execFile } from "node:child_process";

import type { ProcessRow } from "@repo/core/libs/process/process-tree";

const PS_PATH = "/bin/ps";
const PS_ARGS = ["-A", "-o", "pid=,ppid=,pgid=,stat=,lstart="];
const PS_ROW =
  /^\s*(\d+)\s+(\d+)\s+(\d+)\s+(\S+)\s+(\w{3} \w{3} [ \d]\d \d\d:\d\d:\d\d \d{4})\s*$/;
const MAX_OUTPUT_BYTES = 16 * 1024 * 1024;
const TIMEOUT_MS = 5000;

export class PsProcessTableClient {
  public read(): Promise<ProcessRow[]> {
    return new Promise((resolve, reject) => {
      execFile(
        PS_PATH,
        PS_ARGS,
        {
          encoding: "utf8",
          maxBuffer: MAX_OUTPUT_BYTES,
          timeout: TIMEOUT_MS,
          killSignal: "SIGKILL",
          env: { LC_ALL: "C", TZ: "UTC" },
        },
        (error, stdout) => {
          if (error === null) {
            resolve(parsePsTable(stdout));
          } else {
            reject(error);
          }
        },
      );
    });
  }
}

export function parsePsTable(output: string): ProcessRow[] {
  return output.split("\n").flatMap((line) => {
    const match = PS_ROW.exec(line);
    if (match === null) {
      return [];
    }
    const [, pid, ppid, pgid, stat, startedAt] = match;
    return [
      {
        pid: Number(pid),
        ppid: Number(ppid),
        pgid: Number(pgid),
        startedAtSeconds: Math.floor(
          Date.parse(`${startedAt ?? ""} UTC`) / 1000,
        ),
        isZombie: stat?.startsWith("Z") ?? false,
      },
    ];
  });
}
