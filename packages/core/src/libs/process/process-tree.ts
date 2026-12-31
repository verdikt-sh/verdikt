export interface ProcessRow {
  pid: number;
  ppid: number;
  pgid: number;
  startedAtSeconds: number;
  isZombie: boolean;
}

export interface ProcessIdentity {
  pid: number;
  startedAtSeconds: number;
}

export interface ProcessTree {
  root: ProcessIdentity;
  members: ProcessIdentity[];
}

export interface ProtectedProcesses {
  pids: ReadonlySet<number>;
  pgids: ReadonlySet<number>;
}

export interface ExpandedTree {
  rows: ProcessRow[];
  groups: number[];
  tree: ProcessTree;
}

export type ProcessSignal = "SIGHUP" | "SIGTERM" | "SIGKILL";

export type SignalTarget = { pid: number } | { pgid: number };

export type SignalOutcome = "sent" | "gone" | "denied";

export const PROCESS_MARKER = "VERDIKT_PROCESS_ID";

export const LAUNCHD_PID = 1;

export const FIRST_USER_PID = 2;

export function protectedProcesses(
  rows: readonly ProcessRow[],
  selfPid: number,
): ProtectedProcesses {
  const byPid = new Map(rows.map((row) => [row.pid, row]));
  const pids = new Set([selfPid]);
  const pgids = new Set([0, LAUNCHD_PID]);
  let current = byPid.get(selfPid) ?? null;
  while (current !== null) {
    pids.add(current.ppid);
    pgids.add(current.pgid);
    current =
      current.ppid < FIRST_USER_PID ? null : (byPid.get(current.ppid) ?? null);
  }
  return { pids, pgids };
}

export function orphanParents(
  protection: ProtectedProcesses,
  selfPid: number,
): ReadonlySet<number> {
  return new Set([
    LAUNCHD_PID,
    ...[...protection.pids].filter((pid) => pid !== selfPid),
  ]);
}

export function isSameProcess(
  row: ProcessRow,
  identity: ProcessIdentity,
): boolean {
  return (
    row.pid === identity.pid &&
    row.startedAtSeconds === identity.startedAtSeconds
  );
}

export function expandTree({
  rows,
  tree,
  protection,
}: {
  rows: readonly ProcessRow[];
  tree: ProcessTree;
  protection: ProtectedProcesses;
}): ExpandedTree {
  const isFree = (row: ProcessRow): boolean =>
    row.pid >= FIRST_USER_PID && !protection.pids.has(row.pid);
  const byPid = new Map(rows.map((row) => [row.pid, row]));
  const found = new Map<number, ProcessRow>();
  for (const identity of [tree.root, ...tree.members]) {
    const row = byPid.get(identity.pid);
    if (row !== undefined && isSameProcess(row, identity) && isFree(row)) {
      found.set(row.pid, row);
    }
  }
  const trusted = new Set(
    [...found.values()]
      .map((row) => row.pgid)
      .filter((pgid) => !protection.pgids.has(pgid)),
  );
  for (const row of rows) {
    if (
      trusted.has(row.pgid) &&
      row.startedAtSeconds >= tree.root.startedAtSeconds &&
      isFree(row)
    ) {
      found.set(row.pid, row);
    }
  }
  addDescendants({ rows, found, isFree });
  const live = [...found.values()].filter((row) => !row.isZombie);
  return {
    rows: live,
    groups: [...new Set(live.map((row) => row.pgid))].filter(
      (pgid) =>
        trusted.has(pgid) &&
        rows.every(
          (row) => row.pgid !== pgid || row.isZombie || found.has(row.pid),
        ),
    ),
    tree: {
      root: tree.root,
      members: live
        .filter((row) => row.pid !== tree.root.pid)
        .map((row) => ({
          pid: row.pid,
          startedAtSeconds: row.startedAtSeconds,
        })),
    },
  };
}

export function orphansIn({
  rows,
  tree,
}: Pick<ExpandedTree, "rows" | "tree">): ProcessRow[] {
  const root = rows.find((row) => isSameProcess(row, tree.root)) ?? null;
  if (root === null) {
    return [];
  }
  const underRoot = new Map([[root.pid, root]]);
  addDescendants({ rows, found: underRoot, isFree: () => true });
  return rows.filter((row) => !underRoot.has(row.pid));
}

export function signalTargets({ groups, rows }: ExpandedTree): SignalTarget[] {
  const inGroups = new Set(groups);
  return [
    ...groups.map((pgid) => ({ pgid })),
    ...rows
      .filter((row) => !inGroups.has(row.pgid))
      .map((row) => ({ pid: row.pid })),
  ];
}

function addDescendants({
  rows,
  found,
  isFree,
}: {
  rows: readonly ProcessRow[];
  found: Map<number, ProcessRow>;
  isFree: (row: ProcessRow) => boolean;
}): void {
  const children = new Map<number, ProcessRow[]>();
  for (const row of rows) {
    const siblings = children.get(row.ppid);
    if (siblings === undefined) {
      children.set(row.ppid, [row]);
    } else {
      siblings.push(row);
    }
  }
  const pending = [...found.keys()];
  for (let pid = pending.pop(); pid !== undefined; pid = pending.pop()) {
    for (const child of children.get(pid) ?? []) {
      if (!found.has(child.pid) && isFree(child)) {
        found.set(child.pid, child);
        pending.push(child.pid);
      }
    }
  }
}
