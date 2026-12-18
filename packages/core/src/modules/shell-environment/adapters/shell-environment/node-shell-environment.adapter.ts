import { type ChildProcess, spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { accessSync, constants, statSync } from "node:fs";
import { access, stat } from "node:fs/promises";
import { homedir, userInfo } from "node:os";
import { basename } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";

import { sendSignal } from "@repo/core/libs/process/process-signal";
import {
  cleanLaunchEnvironment,
  cleanShellEnvironment,
  SHELL_READ_GUARDS,
} from "@repo/core/libs/process/shell-environment";
import type {
  ShellContext,
  ShellEnvironmentPort,
  ShellReadFailureReason,
  ShellReadInput,
  ShellReadMode,
  ShellReadResult,
} from "@repo/core/modules/shell-environment/adapters/shell-environment/shell-environment.port";

export interface NodeShellEnvironmentOptions {
  launchEnv: NodeJS.ProcessEnv;
  lastResortShell: string;
  fallbackShells?: string[];
  killGraceMs?: number;
  lingerMs?: number;
  drainMs?: number;
  maxOutputChars?: number;
}

const DEFAULT_KILL_GRACE_MS = 1000;
const KILL_WAIT_MS = 500;
const GROUP_POLL_MS = 25;
const DEFAULT_LINGER_MS = 5000;
const DEFAULT_DRAIN_MS = 300;
const DEFAULT_MAX_OUTPUT_CHARS = 8 * 1024 * 1024;
const STDERR_TAIL_CHARS = 2048;

export class NodeShellEnvironmentAdapter implements ShellEnvironmentPort {
  private readonly launchEnv: Record<string, string>;

  public constructor(private readonly options: NodeShellEnvironmentOptions) {
    this.launchEnv = cleanLaunchEnvironment(
      Object.fromEntries(
        Object.entries(options.launchEnv).filter(
          (entry): entry is [string, string] => entry[1] !== undefined,
        ),
      ),
    );
  }

  public context(): ShellContext {
    return {
      launchEnv: this.launchEnv,
      home: this.launchEnv.HOME ?? homedir(),
    };
  }

  public async runnable(path: string): Promise<boolean> {
    try {
      const [found] = await Promise.all([
        stat(path),
        access(path, constants.X_OK),
      ]);
      return found.isFile();
    } catch {
      return false;
    }
  }

  public read(input: ShellReadInput): Promise<ShellReadResult> {
    if (input.signal.aborted) {
      return Promise.resolve(failure("stopped"));
    }
    return this.runShell(input);
  }

  private async runShell({
    mode,
    timeoutMs,
    signal,
  }: ShellReadInput): Promise<ShellReadResult> {
    const { home } = this.context();
    const shell = this.pickShell();
    const mark = randomBytes(12).toString("hex");
    const child = spawn(
      shell,
      [...shellFlags(shell, mode), captureCommand(shell, mark)],
      {
        cwd: home,
        env: {
          ...this.launchEnv,
          ...SHELL_READ_GUARDS,
        },
        detached: true,
        stdio: ["ignore", "pipe", "pipe"],
      },
    );
    const outcome = Promise.withResolvers<ShellReadResult>();
    const exited = Promise.withResolvers<void>();
    let stdout = "";
    let stderr = "";
    const run = { hasExited: false };
    let settled = false;

    const maxOutput = this.options.maxOutputChars ?? DEFAULT_MAX_OUTPUT_CHARS;
    const stop = (reason: ShellReadFailureReason, detail: string): void => {
      if (settled) return;
      settled = true;
      void this.terminate(child, exited.promise).then(() => {
        outcome.resolve(failure(reason, { detail, stderr }));
      });
    };
    const give = (result: ShellReadResult): void => {
      if (settled) return;
      settled = true;
      outcome.resolve(result);
    };

    const timer = setTimeout(() => {
      stop("timed-out", `no answer after ${String(timeoutMs)} ms`);
    }, timeoutMs);
    const onAbort = (): void => stop("stopped", "");
    signal.addEventListener("abort", onAbort, { once: true });

    child.stdout.setEncoding("utf8").on("data", (chunk: string) => {
      if (settled) return;
      stdout += chunk;
      const parsed = this.parseOutput(stdout, mark);
      if (parsed === "incomplete") {
        if (stdout.length > maxOutput) {
          stop("output-too-large", `more than ${String(maxOutput)} characters`);
        }
        return;
      }
      give(parsed);
    });
    child.stderr.setEncoding("utf8").on("data", (chunk: string) => {
      stderr = (stderr + chunk).slice(-STDERR_TAIL_CHARS);
    });
    child.once("error", (error) => {
      run.hasExited = true;
      exited.resolve();
      give(failure("spawn-failed", { detail: `${shell}: ${error.message}` }));
    });
    child.once("exit", (code, exitSignal) => {
      run.hasExited = true;
      exited.resolve();
      const detail =
        exitSignal === null
          ? `exit code ${String(code)}`
          : `killed by ${exitSignal}`;
      const noOutput = (): void =>
        give(failure("exited-without-output", { detail, stderr }));
      child.once("close", noOutput);
      setTimeout(noOutput, this.options.drainMs ?? DEFAULT_DRAIN_MS);
    });

    const result = await outcome.promise;
    clearTimeout(timer);
    signal.removeEventListener("abort", onAbort);
    child.stdout.destroy();
    child.stderr.destroy();
    child.unref();
    if (result.ok && !run.hasExited && child.pid !== undefined) {
      const { pid } = child;
      setTimeout(() => {
        if (!run.hasExited) sendSignal({ pid }, "SIGKILL");
      }, this.options.lingerMs ?? DEFAULT_LINGER_MS).unref();
    }
    return result;
  }

  private parseOutput(
    stdout: string,
    mark: string,
  ): ShellReadResult | "incomplete" {
    const start = stdout.indexOf(mark);
    const end = start === -1 ? -1 : stdout.indexOf(mark, start + mark.length);
    if (end === -1) {
      return "incomplete";
    }
    const cleaned = cleanShellEnvironment(
      parseEnvironment(stdout.slice(start + mark.length, end)),
      isFile,
    );
    return cleaned.PATH === undefined || cleaned.PATH === ""
      ? failure("no-path", { detail: "the shell gave no usable PATH" })
      : { ok: true, env: cleaned };
  }

  private async terminate(
    child: ChildProcess,
    exited: Promise<void>,
  ): Promise<void> {
    const { pid } = child;
    if (pid === undefined) {
      return;
    }
    sendSignal({ pgid: pid }, "SIGTERM");
    const deadline =
      performance.now() + (this.options.killGraceMs ?? DEFAULT_KILL_GRACE_MS);
    while (performance.now() < deadline && groupAlive(pid)) {
      await sleep(GROUP_POLL_MS);
    }
    sendSignal({ pgid: pid }, "SIGKILL");
    await Promise.race([exited, sleep(KILL_WAIT_MS)]);
  }

  private pickShell(): string {
    const candidates = [
      this.launchEnv.SHELL,
      ...(this.options.fallbackShells ?? [
        userShell(),
        this.options.lastResortShell,
      ]),
    ].filter(
      (entry): entry is string =>
        entry !== undefined && entry !== null && entry !== "",
    );
    return (
      candidates.find((entry) => isExecutable(entry)) ??
      candidates.at(-1) ??
      this.options.lastResortShell
    );
  }
}

function shellFlags(shell: string, mode: ShellReadMode): string[] {
  const name = basename(shell);
  if (name === "csh" || name === "tcsh") {
    return mode === "interactive" ? ["-ic"] : ["-c"];
  }
  return mode === "interactive" ? ["-i", "-l", "-c"] : ["-l", "-c"];
}

function captureCommand(shell: string, mark: string): string {
  const runner = basename(shell) === "nu" ? "^" : "";
  return `${runner}/bin/sh -c 'printf %s ${mark}; /usr/bin/env -0; printf %s ${mark}'`;
}

function parseEnvironment(text: string): Record<string, string> {
  return Object.fromEntries(
    text.split("\0").flatMap((entry) => {
      const at = entry.indexOf("=");
      return at < 1 ? [] : [[entry.slice(0, at), entry.slice(at + 1)]];
    }),
  );
}

function failure(
  reason: ShellReadFailureReason,
  { detail = "", stderr = "" }: { detail?: string; stderr?: string } = {},
): ShellReadResult {
  return { ok: false, reason, detail, stderr };
}

function groupAlive(pgid: number): boolean {
  try {
    process.kill(-pgid, 0);
    return true;
  } catch {
    return false;
  }
}

function isFile(path: string): boolean {
  try {
    return statSync(path).isFile();
  } catch {
    return false;
  }
}

function isExecutable(path: string): boolean {
  try {
    accessSync(path, constants.X_OK);
    return true;
  } catch {
    return false;
  }
}

function userShell(): string | null {
  try {
    return userInfo().shell;
  } catch {
    return null;
  }
}
