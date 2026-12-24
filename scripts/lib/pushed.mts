import { execFileSync, spawnSync } from "node:child_process";

export const PUSH_BASE = "origin/main";

export function mergeBase(): string | null {
  const run = spawnSync("git", ["merge-base", "HEAD", PUSH_BASE], {
    encoding: "utf8",
  });
  return run.status === 0 ? run.stdout.trim() : null;
}

export function gitWords(args: readonly string[]): string[] {
  return execFileSync("git", [...args, "-z"], { encoding: "utf8" })
    .split("\0")
    .filter((word) => word !== "");
}
