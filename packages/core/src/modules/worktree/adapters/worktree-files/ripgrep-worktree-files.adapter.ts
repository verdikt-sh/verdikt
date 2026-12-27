import { access, readFile } from "node:fs/promises";
import { basename, dirname, join, resolve } from "node:path";

import { comparePaths } from "@repo/core/libs/paths/path-order";
import type { LoggerPort } from "@repo/core/modules/logging/adapters/logger/logger.port";
import type {
  ProcessService,
  RunOutput,
} from "@repo/core/modules/process/process.service";
import type { ShellEnvironmentService } from "@repo/core/modules/shell-environment/shell-environment.service";
import { RipgrepClient } from "@repo/core/modules/worktree/adapters/worktree-files/ripgrep.client";
import type {
  WorktreeFileListing,
  WorktreeFilesInput,
  WorktreeFilesPort,
} from "@repo/core/modules/worktree/adapters/worktree-files/worktree-files.port";
import { TASKS_FOLDER } from "@repo/core/modules/worktree/domain/worktree/worktree.types";

export interface RipgrepWorktreeFilesAdapterOptions {
  processes: Pick<ProcessService, "run">;
  shell: Pick<ShellEnvironmentService, "agentEnvironment" | "whenUsable">;
  logger: Pick<LoggerPort, "warn">;
  ripgrep?: Pick<RipgrepClient, "path">;
}

interface Scan {
  id: string;
  worktree: string;
  rg: string;
  env: Record<string, string>;
  args: string[];
  absentIsEmpty: boolean;
}

interface Scanned {
  paths: string[];
  cut: boolean;
}

const LISTED = [
  "--files",
  "--null",
  "--hidden",
  "--no-config",
  "--sort",
  "path",
  "--glob",
  "!**/.git/",
];
const TIMEOUT_MS = 15_000;
const MAX_BYTES = 8 * 1024 * 1024;
const GIT_MARKER = ".git";
const GITDIR = /^gitdir:\s*(.+?)\s*$/mu;
const MET_ERRORS = 2;

const decoder = new TextDecoder();

function* merged(
  left: readonly string[],
  right: readonly string[],
): Generator<string> {
  let leftAt = 0;
  let rightAt = 0;
  let last: string | null = null;
  for (;;) {
    const fromLeft = left[leftAt] ?? null;
    const fromRight = right[rightAt] ?? null;
    if (fromLeft === null && fromRight === null) {
      return;
    }
    const takeLeft =
      fromRight === null ||
      (fromLeft !== null && comparePaths(fromLeft, fromRight) <= 0);
    const next = takeLeft ? fromLeft : fromRight;
    if (takeLeft) {
      leftAt += 1;
    } else {
      rightAt += 1;
    }
    if (next !== null && next !== last) {
      last = next;
      yield next;
    }
  }
}

function isGitMarker(path: string): boolean {
  return basename(path) === GIT_MARKER;
}

async function exists(path: string): Promise<boolean> {
  try {
    await access(path);
    return true;
  } catch {
    return false;
  }
}

export class RipgrepWorktreeFilesAdapter implements WorktreeFilesPort {
  private readonly ripgrep: Pick<RipgrepClient, "path">;

  public constructor(
    private readonly options: RipgrepWorktreeFilesAdapterOptions,
  ) {
    this.ripgrep = options.ripgrep ?? new RipgrepClient();
  }

  public async list({
    id,
    worktree,
    slug,
    maxFiles,
  }: WorktreeFilesInput): Promise<WorktreeFileListing | null> {
    let rg: string;
    try {
      rg = await this.ripgrep.path();
    } catch (error) {
      this.options.logger.warn("ripgrep could not be found", { err: error });
      return null;
    }
    await this.options.shell.whenUsable();
    const env = this.options.shell.agentEnvironment({});
    const [rest, taskFolder] = await Promise.all([
      this.scan({
        id,
        worktree,
        rg,
        env,
        args: LISTED,
        absentIsEmpty: false,
      }),
      slug === null
        ? { paths: [], cut: false }
        : this.scan({
            id,
            worktree,
            rg,
            env,
            args: [...LISTED, "--no-ignore", "--", `${TASKS_FOLDER}/${slug}`],
            absentIsEmpty: true,
          }),
    ]);
    if (rest === null || taskFolder === null) {
      return null;
    }
    const nested = await this.nestedWorktrees(worktree, [
      ...rest.paths,
      ...taskFolder.paths,
    ]);
    const files: string[] = [];
    let truncated = rest.cut || taskFolder.cut;
    for (const path of merged(rest.paths, taskFolder.paths)) {
      if (
        isGitMarker(path) ||
        nested.some((prefix) => path.startsWith(prefix))
      ) {
        continue;
      }
      if (files.length === maxFiles) {
        truncated = true;
        break;
      }
      files.push(path);
    }
    return { files, truncated };
  }

  private async scan({
    id,
    worktree,
    rg,
    env,
    args,
    absentIsEmpty,
  }: Scan): Promise<Scanned | null> {
    let ran: RunOutput;
    try {
      ran = await this.options.processes.run({
        owner: { kind: "worktree-files", id: id },
        command: rg,
        args,
        cwd: worktree,
        env,
        timeoutMs: TIMEOUT_MS,
        maxBytes: MAX_BYTES,
      });
    } catch (error) {
      this.options.logger.warn("ripgrep could not be launched", { err: error });
      return null;
    }
    const { code } = ran.exit;
    const silent = ran.output.byteLength === 0;
    if (ran.timedOut || (code !== 0 && code !== 1 && code !== MET_ERRORS)) {
      this.options.logger.warn("ripgrep stopped before listing the files", {
        exit: ran.exit,
        timedOut: ran.timedOut,
      });
      return null;
    }
    if (code === MET_ERRORS && silent) {
      return absentIsEmpty ? { paths: [], cut: false } : null;
    }
    if (code === MET_ERRORS) {
      this.options.logger.warn("ripgrep listed the files with errors", {
        stderr: decoder.decode(ran.stderr),
      });
    }
    return {
      paths: decoder.decode(ran.output).split("\0").slice(0, -1),
      cut: ran.output.byteLength >= MAX_BYTES,
    };
  }

  private async nestedWorktrees(
    worktree: string,
    paths: readonly string[],
  ): Promise<string[]> {
    const markers = paths.filter(
      (path) => path !== GIT_MARKER && isGitMarker(path),
    );
    const linked = await Promise.all(
      markers.map(async (marker) =>
        (await this.isLinkedWorktree(join(worktree, marker)))
          ? marker.slice(0, -GIT_MARKER.length)
          : null,
      ),
    );
    return linked.filter((prefix) => prefix !== null);
  }

  private async isLinkedWorktree(marker: string): Promise<boolean> {
    try {
      const gitdir = GITDIR.exec(await readFile(marker, "utf8"))?.[1] ?? null;
      return (
        gitdir !== null &&
        (await exists(join(resolve(dirname(marker), gitdir), "commondir")))
      );
    } catch {
      return false;
    }
  }
}
