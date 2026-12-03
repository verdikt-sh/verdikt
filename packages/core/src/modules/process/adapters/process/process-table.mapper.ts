import type { ProcessRow } from "@repo/core/libs/process/process-tree";

const COMMAND_MAX_CHARS = 200;
const SELF_TEST_SLACK_MS = 60_000;

export function testOwnRow(table: string, self: ProcessRow | null): void {
  if (self?.ppid !== process.ppid) {
    throw new Error(`${table} self-test failed: own pid or parent not found`);
  }
  const startedAt = self.startedAtSeconds * 1000;
  const earliest = performance.timeOrigin - SELF_TEST_SLACK_MS;
  if (startedAt < earliest || startedAt > Date.now()) {
    throw new Error(`${table} self-test failed: own start time is wrong`);
  }
}

export function commandLine(args: readonly string[]): string {
  return args.join(" ").slice(0, COMMAND_MAX_CHARS);
}

export function markerIn(
  environment: readonly string[],
  markerName: string,
): string | null {
  const prefix = `${markerName}=`;
  const entry = environment.find((value) => value.startsWith(prefix));
  return entry === undefined ? null : entry.slice(prefix.length);
}
