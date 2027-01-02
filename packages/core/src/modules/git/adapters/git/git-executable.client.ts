import { isAbsolute, join } from "node:path";

import { LruMap } from "@repo/core/libs/cache/lru-map";
import { ExceptionBase } from "@repo/core/libs/exceptions/exception.base";
import { EXCEPTION_CODES } from "@repo/core/libs/exceptions/exception.codes";
import { isRunnableFile } from "@repo/core/libs/fs/is-runnable-file";
import {
  succeeded,
  text,
} from "@repo/core/modules/git/adapters/git/git-output.mapper";
import type { GitReadInvocation } from "@repo/core/modules/git/adapters/git/git-uncommitted.client";
import {
  filterOverridesOf,
  isCrossedByAnotherWorktree,
} from "@repo/core/modules/git/adapters/git/git-worktree.mapper";
import type { LoggerPort } from "@repo/core/modules/logging/adapters/logger/logger.port";
import type {
  ProcessService,
  RunOutput,
} from "@repo/core/modules/process/process.service";
import type { ShellEnvironmentService } from "@repo/core/modules/shell-environment/shell-environment.service";

export interface GitExecutableOptions {
  processes: Pick<ProcessService, "run">;
  shell: Pick<
    ShellEnvironmentService,
    "agentEnvironment" | "earlyEnvironment" | "whenUsable"
  >;
  logger: Pick<LoggerPort, "warn">;
  needsDeveloperTools: boolean;
}

export interface GitInternalOptions {
  timeoutMs?: number;
  maxBytes?: number;
  overrides?: string[];
  input?: Uint8Array;
  env?: Record<string, string>;
}

interface GitUserRun {
  invocation: GitReadInvocation;
  timeoutMs: number;
}

interface GitEarlyRead {
  early: (inherited: Record<string, string>) => Promise<RunOutput>;
  settled: (git: string) => Promise<RunOutput>;
}

export interface GitSnapshotStep {
  command: string;
  ran: RunOutput;
}

export const READ_TIMEOUT_MS = 10_000;
export const MAX_BYTES = 1024 * 1024;
const FAILURES_TOLD_MAX_LENGTH = 1024 * 1024;
const XCODE_SELECT = "/usr/bin/xcode-select";
const NO_MATCH_EXIT = 1;
const FATAL_EXIT = 128;
const TRIES_WHEN_CROSSED = 4;

export type GitFilters = string[] | "timed-out" | null;

const decoder = new TextDecoder();

const INTERNAL_CONFIG = [
  "-c",
  "core.hooksPath=/dev/null",
  "-c",
  "core.fsmonitor=false",
  "-c",
  "safe.bareRepository=explicit",
  "-c",
  "protocol.allow=never",
];

const INTERNAL_ENV = {
  GIT_TERMINAL_PROMPT: "0",
  GIT_OPTIONAL_LOCKS: "0",
  LC_ALL: "C",
};

function isAnswer({ exit, timedOut }: RunOutput): boolean {
  return !timedOut && exit.code !== null && exit.code <= NO_MATCH_EXIT;
}

export class GitExecutableClient {
  private readonly told = new LruMap<true>(FAILURES_TOLD_MAX_LENGTH);

  public constructor(private readonly options: GitExecutableOptions) {}

  public async locate(searchPath: string): Promise<string | null> {
    const candidates = searchPath
      .split(":")
      .filter((folder) => isAbsolute(folder))
      .map((folder) => join(folder, "git"));
    const runnable = await Promise.all(candidates.map(isRunnableFile));
    return candidates[runnable.indexOf(true)] ?? null;
  }

  public async developerToolsInstalled(): Promise<boolean> {
    if (!this.options.needsDeveloperTools) {
      return true;
    }
    const ran = await this.launched(
      this.probed({ git: XCODE_SELECT, args: ["-p"], cwd: "/" }),
    );
    return ran !== null && succeeded(ran);
  }

  public async version(executable: string): Promise<string | null> {
    const ran = await this.launched(
      this.probed({ git: executable, args: ["version"], cwd: "/" }),
    );
    return ran !== null && succeeded(ran) ? text(ran.output) : null;
  }

  public async launched(
    running: Promise<RunOutput>,
  ): Promise<RunOutput | null> {
    try {
      return await running;
    } catch (error) {
      this.options.logger.warn("git could not be launched", { err: error });
      return null;
    }
  }

  public isSnapshotStepDone(
    { root }: { root: string },
    { command, ran }: GitSnapshotStep,
  ): boolean {
    if (succeeded(ran)) {
      return true;
    }
    const failure = {
      root,
      command,
      code: ran.exit.code,
      timedOut: ran.timedOut,
      stderr: text(ran.stderr),
    };
    const key = JSON.stringify(failure);
    if (this.told.get(key) === null) {
      this.told.set(key, { value: true, size: key.length });
      this.options.logger.warn("git could not snapshot a worktree", failure);
    }
    return false;
  }

  public async read(
    invocation: GitReadInvocation,
    options: GitInternalOptions = {},
  ): Promise<RunOutput> {
    return this.earlyFirst(invocation.git, {
      early: (inherited) => this.inside(invocation, { ...options, inherited }),
      settled: (git) => this.internal({ ...invocation, git }, options),
    });
  }

  public async internal(
    invocation: GitReadInvocation,
    options: GitInternalOptions = {},
  ): Promise<RunOutput> {
    await this.options.shell.whenUsable();
    return this.inside(invocation, { ...options, inherited: null });
  }

  public async uncrossed<T extends RunOutput | null>(
    run: () => Promise<T>,
  ): Promise<T> {
    let ran = await run();
    for (
      let tried = 1;
      tried < TRIES_WHEN_CROSSED &&
      ran?.exit.code === FATAL_EXIT &&
      isCrossedByAnotherWorktree(text(ran.stderr));
      tried += 1
    ) {
      this.options.logger.warn(
        "git runs again: it met the entry of a worktree another git was writing",
        { tried },
      );
      ran = await run();
    }
    return ran;
  }

  public async tool(
    command: string,
    args: string[],
  ): Promise<RunOutput | null> {
    await this.options.shell.whenUsable();
    return this.launched(
      this.run({
        invocation: { git: command, args, cwd: "/" },
        config: [],
        env: this.options.shell.agentEnvironment({ LC_ALL: "C" }),
        timeoutMs: READ_TIMEOUT_MS,
        maxBytes: MAX_BYTES,
      }),
    );
  }

  public async user({
    early = false,
    ...input
  }: GitUserRun & { early?: boolean }): Promise<RunOutput> {
    if (early) {
      const { invocation } = input;
      return this.earlyFirst(invocation.git, {
        early: (inherited) => this.asUser(input, inherited),
        settled: (git) =>
          this.user({ ...input, invocation: { ...invocation, git } }),
      });
    }
    await this.options.shell.whenUsable();
    return this.asUser(input, null);
  }

  public async filterOverrides(
    invocation: GitReadInvocation,
  ): Promise<string[]> {
    const overrides = await this.filters(invocation, READ_TIMEOUT_MS);
    if (Array.isArray(overrides)) {
      return overrides;
    }
    throw new Error("git could not read the repository's filters", {
      cause: { read: overrides ?? "failed" },
    });
  }

  public async filters(
    { git, cwd }: GitReadInvocation,
    timeoutMs: number,
  ): Promise<GitFilters> {
    const ran = await this.internal(
      {
        git,
        args: ["config", "-z", "--name-only", "--get-regexp", "^filter\\."],
        cwd,
      },
      { timeoutMs },
    );
    if (succeeded(ran)) {
      return filterOverridesOf(decoder.decode(ran.output));
    }
    if (ran.timedOut) {
      return "timed-out";
    }
    return ran.exit.code === NO_MATCH_EXIT ? [] : null;
  }

  private async earlyFirst(
    git: string,
    { early, settled }: GitEarlyRead,
  ): Promise<RunOutput> {
    const inherited = this.options.shell.earlyEnvironment();
    if (inherited === null) {
      return settled(git);
    }
    const ran = await this.startedEarly(early(inherited));
    if (ran !== null && isAnswer(ran)) {
      return ran;
    }
    await this.options.shell.whenUsable();
    const { PATH = "" } = this.options.shell.agentEnvironment({});
    return settled((await this.locate(PATH)) ?? git);
  }

  private async startedEarly(
    running: Promise<RunOutput>,
  ): Promise<RunOutput | null> {
    try {
      return await running;
    } catch (error) {
      if (
        error instanceof ExceptionBase &&
        error.code === EXCEPTION_CODES.PROCESS_CWD_INVALID
      ) {
        throw error;
      }
      this.options.logger.warn("git could not be launched", { err: error });
      return null;
    }
  }

  private asUser(
    { invocation, timeoutMs }: GitUserRun,
    inherited: Record<string, string> | null,
  ): Promise<RunOutput> {
    return this.run({
      invocation,
      config: [],
      env: {
        ...(inherited ?? this.options.shell.agentEnvironment({})),
        LANGUAGE: "C",
        GIT_TERMINAL_PROMPT: "0",
      },
      timeoutMs,
      maxBytes: MAX_BYTES,
      beforeShell: inherited !== null,
    });
  }

  private async probed(invocation: GitReadInvocation): Promise<RunOutput> {
    const inherited = this.options.shell.earlyEnvironment();
    return inherited === null
      ? this.internal(invocation)
      : this.inside(invocation, { inherited });
  }

  private inside(
    invocation: GitReadInvocation,
    {
      inherited,
      ...options
    }: GitInternalOptions & { inherited: Record<string, string> | null },
  ): Promise<RunOutput> {
    const env = Object.fromEntries(
      Object.entries(
        inherited ?? this.options.shell.agentEnvironment({}),
      ).filter(([name]) => !name.startsWith("GIT_")),
    );
    const config = invocation.git === XCODE_SELECT ? [] : INTERNAL_CONFIG;
    return this.run({
      invocation,
      config: [...config, ...(options.overrides ?? [])],
      env: { ...env, ...INTERNAL_ENV, ...options.env },
      timeoutMs: options.timeoutMs ?? READ_TIMEOUT_MS,
      maxBytes: options.maxBytes ?? MAX_BYTES,
      beforeShell: inherited !== null,
      ...(options.input === undefined ? {} : { input: options.input }),
    });
  }

  private async run({
    invocation,
    config,
    env,
    timeoutMs,
    maxBytes,
    beforeShell = false,
    input,
  }: {
    invocation: GitReadInvocation;
    config: readonly string[];
    env: Record<string, string>;
    timeoutMs: number;
    maxBytes: number;
    beforeShell?: boolean;
    input?: Uint8Array;
  }): Promise<RunOutput> {
    return this.options.processes.run({
      owner: { kind: "git", id: invocation.args[0] ?? "git" },
      command: invocation.git,
      args: [...config, ...invocation.args],
      cwd: invocation.cwd,
      env,
      timeoutMs,
      maxBytes,
      ...(beforeShell ? { beforeShell } : {}),
      ...(input === undefined ? {} : { input }),
    });
  }
}
