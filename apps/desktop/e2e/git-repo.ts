import { execFileSync } from "node:child_process";
import {
  chmodSync,
  existsSync,
  mkdirSync,
  readFileSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";

const EXECUTABLE = 0o755;

function quoted(value: string): string {
  return `'${value.replaceAll("'", "'\\''")}'`;
}

function cleanEnv(): Record<string, string> {
  return {
    PATH: process.env.PATH ?? "/usr/bin:/bin",
    HOME: "/var/empty",
    GIT_CONFIG_NOSYSTEM: "1",
    GIT_TERMINAL_PROMPT: "0",
    LC_ALL: "C",
  };
}

export function git(cwd: string, ...args: string[]): string {
  return execFileSync("git", args, {
    cwd,
    env: cleanEnv(),
    encoding: "utf8",
  }).trim();
}

function realGit(): string {
  return execFileSync("sh", ["-c", "command -v git"], {
    env: cleanEnv(),
    encoding: "utf8",
  }).trim();
}

export function createGitRepo(
  folder: string,
  { commit = true }: { commit?: boolean } = {},
): string {
  mkdirSync(folder, { recursive: true });
  git(folder, "init", "--quiet", "--initial-branch=main");
  if (commit) {
    git(
      folder,
      "-c",
      "user.name=Verdikt Test",
      "-c",
      "user.email=test@verdikt.invalid",
      "-c",
      "commit.gpgsign=false",
      "commit",
      "--quiet",
      "--allow-empty",
      "-m",
      "first",
    );
  }
  return folder;
}

export type SlowGit = {
  bin: string;
  arm: () => void;
  started: () => boolean;
  pids: () => number[];
  finished: () => boolean;
};

export type SlowGitOptions = { armed?: boolean };

export function installSlowGit(
  directory: string,
  delaySeconds: number,
  subcommand = "add",
  { armed = true }: SlowGitOptions = {},
): SlowGit {
  const bin = join(directory, "slow-git-bin");
  const files = (name: string) =>
    join(directory, `worktree-${subcommand.replaceAll(/\W+/gu, "-")}-${name}`);
  const arming = files("armed");
  const start = files("started");
  const pids = files("pids");
  const mark = files("finished");
  mkdirSync(bin, { recursive: true });
  if (armed) {
    writeFileSync(arming, "");
  }
  const script = join(bin, "git");
  writeFileSync(
    script,
    [
      "#!/bin/sh",
      'for arg in "$@"; do',
      `  if [ "$arg" = ${quoted(subcommand)} ] && [ -e ${quoted(arming)} ]; then`,
      `    sleep ${String(delaySeconds)} &`,
      `    echo "$$ $!" >> ${quoted(pids)}`,
      `    : > ${quoted(start)}`,
      "    wait $!",
      `    ${quoted(realGit())} "$@"`,
      "    code=$?",
      `    : > ${quoted(mark)}`,
      "    exit $code",
      "  fi",
      "done",
      `exec ${quoted(realGit())} "$@"`,
      "",
    ].join("\n"),
  );
  chmodSync(script, EXECUTABLE);
  return {
    bin,
    arm: () => {
      writeFileSync(arming, "");
    },
    started: () => existsSync(start),
    pids: () =>
      existsSync(pids)
        ? readFileSync(pids, "utf8").split(/\s+/u).filter(Boolean).map(Number)
        : [],
    finished: () => existsSync(mark),
  };
}
