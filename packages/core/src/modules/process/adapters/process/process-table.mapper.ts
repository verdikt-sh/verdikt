import {
  isSameProcess,
  type ProcessRow,
  type ProcessTree,
} from "@repo/core/libs/process/process-tree";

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

export function withGroupMembers({
  rows,
  tree,
  groups,
}: {
  rows: readonly ProcessRow[];
  tree: ProcessTree;
  groups: readonly number[];
}): ProcessTree {
  const known = [tree.root, ...tree.members];
  const isKnown = (row: ProcessRow): boolean =>
    known.some((identity) => isSameProcess(row, identity));
  const reused = new Set(
    rows
      .filter((row) => row.pid === row.pgid && !isKnown(row))
      .map((row) => row.pgid),
  );
  const held = new Set(groups.filter((pgid) => !reused.has(pgid)));
  return {
    root: tree.root,
    members: [
      ...tree.members,
      ...rows
        .filter(
          (row) =>
            held.has(row.pgid) &&
            !row.isZombie &&
            row.startedAtSeconds >= tree.root.startedAtSeconds &&
            !isKnown(row),
        )
        .map(({ pid, startedAtSeconds }) => ({ pid, startedAtSeconds })),
    ],
  };
}
