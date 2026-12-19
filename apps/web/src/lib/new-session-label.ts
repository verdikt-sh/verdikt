import type { TaskRun } from "@repo/sdk";

export function startsStandalone(runs: readonly TaskRun[]): boolean {
  return runs.length > 0;
}

export function newSessionLabel(
  standalone: boolean,
): "New session" | "New standalone session" {
  return standalone ? "New standalone session" : "New session";
}
