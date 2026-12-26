import { realpath } from "node:fs/promises";
import { basename } from "node:path";

import {
  lines,
  succeeded,
} from "@repo/core/modules/git/adapters/git/git-output.mapper";
import type { RunOutput } from "@repo/core/modules/process/process.service";

const PS = "/bin/ps";
const LSOF = "lsof";
const ROW = /^\s*(?<pid>\d+)\s+(?<command>.+)$/u;
const GIT = /^git(?:-|$)/u;

export interface GitRunningOptions {
  tool(command: string, args: string[]): Promise<RunOutput | null>;
}

export class GitRunningClient {
  public constructor(private readonly options: GitRunningOptions) {}

  public async isAtWork(root: string): Promise<boolean> {
    const pids = await this.gits();
    if (pids === null) {
      return true;
    }
    if (pids.length === 0) {
      return false;
    }
    const folders = await this.foldersOf(pids);
    const real = await realpath(root);
    const isInside = [...folders.values()].some(
      (folder) => folder === real || folder.startsWith(`${real}/`),
    );
    const untold = pids.filter((pid) => !folders.has(pid));
    if (isInside || untold.length === 0) {
      return isInside;
    }
    const left = await this.gits();
    return left === null || untold.some((pid) => left.includes(pid));
  }

  private async gits(): Promise<string[] | null> {
    const listed = await this.options.tool(PS, ["-A", "-o", "pid=,comm="]);
    if (listed === null || !succeeded(listed)) {
      return null;
    }
    return lines(listed).flatMap((line) => {
      const { pid = "", command = "" } = ROW.exec(line)?.groups ?? {};
      return GIT.test(basename(command.trim())) ? [pid] : [];
    });
  }

  private async foldersOf(
    pids: readonly string[],
  ): Promise<ReadonlyMap<string, string>> {
    const ran = await this.options.tool(LSOF, [
      "-a",
      "-p",
      pids.join(","),
      "-d",
      "cwd",
      "-Fpn",
    ]);
    const folders = new Map<string, string>();
    let pid = "";
    for (const line of ran === null ? [] : lines(ran)) {
      if (line.startsWith("p")) {
        pid = line.slice(1);
      } else if (line.startsWith("n")) {
        folders.set(pid, line.slice(1));
      }
    }
    return folders;
  }
}
