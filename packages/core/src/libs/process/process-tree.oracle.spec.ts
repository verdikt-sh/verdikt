import {
  expandTree,
  type ProcessIdentity,
  type ProcessRow,
  type ProcessTree,
  type ProtectedProcesses,
  protectedProcesses,
  signalTargets,
} from "@repo/core/libs/process/process-tree";
import {
  type Driver,
  type Law,
  type Oracle,
  oracleSuite,
} from "@repo/core/test-utils/oracle";
import { exhaustiveSuite } from "@repo/core/test-utils/oracle-exhaustive-suite";
import * as fc from "fast-check";

interface History {
  table: readonly ProcessRow[];
  tree: ProcessTree;
}

type Expand = typeof expandTree;

const LAWS: Law[] = [
  {
    id: "only-proof-reaches-a-process",
    statement:
      "a tree reaches the recorded processes still under the same pid and start time, the groups they belong to from the root's start on, and every descendant of those, and nothing else",
    authority:
      'ADR-0006: "Only proof kills. A process is ours through its pid and start time in the registry, its exact VERDIKT_PROCESS_ID, or a group holding a recorded member"; process GLOSSARY "Process tree"',
  },
  {
    id: "signals-reach-the-tree-and-nothing-else",
    statement:
      "the processes the signals of a tree hit are exactly its live ones: never the host, its ancestors, launchd or a stranger in the same group",
    authority:
      'ADR-0006: "cleaning up must never kill what is not ours"; process-tree.spec.ts: "never reaches a protected process or group"',
  },
  {
    id: "the-record-keeps-its-root",
    statement:
      "the tree given back keeps its root and names every other live process once",
    authority:
      'process GLOSSARY "Process tree": "A process the host started, with every descendant it found in the same group or under it"',
  },
];

const LIMITS =
  "Tables of up to 12 processes besides launchd and the host. The marker and the working directory are read elsewhere.";

const SELF_PID = 3;
const FIRST_PID = 2;
const LAST_PID = 14;

const pid = fc.integer({ min: FIRST_PID, max: LAST_PID });
const start = fc.integer({ min: 1, max: 3 });

const histories: fc.Arbitrary<History> = fc
  .record({
    drawn: fc.uniqueArray(
      fc.record({
        pid,
        ppid: fc.oneof(fc.constant(1), pid),
        pgid: fc.oneof(fc.constant(1), pid),
        startedAtSeconds: start,
        isZombie: fc.boolean(),
      }),
      { selector: (row) => row.pid, maxLength: LAST_PID },
    ),
    root: fc.record({ pid, startedAtSeconds: start }),
    members: fc.array(fc.record({ pid, startedAtSeconds: start }), {
      maxLength: 3,
    }),
  })
  .map(({ drawn, root, members }) => ({
    table: [
      { pid: 1, ppid: 0, pgid: 1, startedAtSeconds: 0, isZombie: false },
      ...drawn.map((row) => ({
        ...row,
        ppid: row.ppid < row.pid ? row.ppid : 1,
      })),
    ],
    tree: { root: { ...root }, members },
  }));

function sorted(pids: Iterable<number>): number[] {
  return [...new Set(pids)].toSorted((a, b) => a - b);
}

function hostPids(table: readonly ProcessRow[]): Set<number> {
  const pids = new Set([1, SELF_PID]);
  for (let round = 0; round < table.length; round += 1) {
    for (const row of table) {
      if (pids.has(row.pid) && row.pid !== 1) pids.add(row.ppid);
    }
  }
  return pids;
}

function reached({ table, tree }: History): ProcessRow[] {
  const host = hostPids(table);
  const hostGroups = new Set([
    0,
    1,
    ...table.filter((row) => host.has(row.pid)).map((row) => row.pgid),
  ]);
  const free = table.filter((row) => !host.has(row.pid));
  const recorded = free.filter((row) =>
    [tree.root, ...tree.members].some(
      (identity) =>
        identity.pid === row.pid &&
        identity.startedAtSeconds === row.startedAtSeconds,
    ),
  );
  const found = new Set(
    free.filter(
      (row) =>
        recorded.includes(row) ||
        (row.startedAtSeconds >= tree.root.startedAtSeconds &&
          !hostGroups.has(row.pgid) &&
          recorded.some((member) => member.pgid === row.pgid)),
    ),
  );
  for (let round = 0; round < table.length; round += 1) {
    for (const row of free) {
      if ([...found].some((parent) => parent.pid === row.ppid)) found.add(row);
    }
  }
  return [...found].filter((row) => !row.isZombie);
}

function membersOf(rows: readonly ProcessIdentity[], root: number): string[] {
  return rows
    .filter((row) => row.pid !== root)
    .map((row) => `${String(row.pid)}@${String(row.startedAtSeconds)}`)
    .toSorted();
}

function driverWith(
  expand: Expand,
  protect: (table: readonly ProcessRow[]) => ProtectedProcesses,
): Driver<History> {
  return ({ table, tree }, observe) => {
    const expanded = expand({ rows: table, tree, protection: protect(table) });
    observe("reached", sorted(expanded.rows.map((row) => row.pid)));
    const targets = signalTargets(expanded);
    observe(
      "signalled",
      sorted(
        table
          .filter(
            (row) =>
              !row.isZombie &&
              targets.some((target) =>
                "pid" in target
                  ? target.pid === row.pid
                  : target.pgid === row.pgid,
              ),
          )
          .map((row) => row.pid),
      ),
    );
    observe("record", {
      root: expanded.tree.root,
      members: expanded.tree.members
        .map((row) => `${String(row.pid)}@${String(row.startedAtSeconds)}`)
        .toSorted(),
    });
  };
}

function protectHost(table: readonly ProcessRow[]): ProtectedProcesses {
  return protectedProcesses(table, SELF_PID);
}

function statesOf(history: History): string[] {
  const live = reached(history);
  const { table, tree } = history;
  const pids = new Set(live.map((row) => row.pid));
  const states = [live.length === 0 ? "nothing left" : "something left"];
  if (live.some((row) => live.some((other) => other.ppid === row.pid))) {
    states.push("a descendant");
  }
  if (
    live.some(
      (row) =>
        live.filter((other) => other.ppid === row.pid).length > 1 &&
        row.pid === tree.root.pid,
    )
  ) {
    states.push("two children of the root");
  }
  if (
    table.some(
      (row) =>
        !row.isZombie &&
        !pids.has(row.pid) &&
        live.some((other) => other.pgid === row.pgid),
    )
  ) {
    states.push("a group shared with a stranger");
  }
  if (
    table.some(
      (row) =>
        row.pid === tree.root.pid &&
        row.startedAtSeconds !== tree.root.startedAtSeconds,
    )
  ) {
    states.push("the root's pid reused");
  }
  return states;
}

function processRow(
  pidOf: number,
  link: { ppid: number; pgid: number; start: number },
): ProcessRow {
  return {
    pid: pidOf,
    ppid: link.ppid,
    pgid: link.pgid,
    startedAtSeconds: link.start,
    isZombie: false,
  };
}

const ORACLE: Oracle<History> = {
  name: "process tree",
  owns: ["packages/core/src/libs/process/process-tree.ts"],
  laws: LAWS,
  limits: LIMITS,
  checkpoints: {
    reached: "only-proof-reaches-a-process",
    signalled: "signals-reach-the-tree-and-nothing-else",
    record: "the-record-keeps-its-root",
  },
  histories,
  constructed: {
    "two children of the root, each in a group of its own": {
      table: [
        processRow(5, { ppid: 1, pgid: 5, start: 1 }),
        processRow(6, { ppid: 5, pgid: 6, start: 1 }),
        processRow(7, { ppid: 5, pgid: 7, start: 1 }),
      ],
      tree: { root: { pid: 5, startedAtSeconds: 1 }, members: [] },
    },
    "a member older than the root in its group": {
      table: [
        processRow(5, { ppid: 1, pgid: 5, start: 2 }),
        processRow(6, { ppid: 1, pgid: 5, start: 1 }),
      ],
      tree: { root: { pid: 5, startedAtSeconds: 2 }, members: [] },
    },
  },
  model: (history) => {
    const live = reached(history);
    const pids = sorted(live.map((entry) => entry.pid));
    const { root } = history.tree;
    return [
      { checkpoint: "reached", value: pids },
      { checkpoint: "signalled", value: pids },
      {
        checkpoint: "record",
        value: { root, members: membersOf(live, root.pid) },
      },
    ];
  },
  driver: driverWith(expandTree, protectHost),
  reach: {
    states: [
      "nothing left",
      "something left",
      "a descendant",
      "two children of the root",
      "a group shared with a stranger",
      "the root's pid reused",
    ],
    classify: statesOf,
  },
  calibrations: [
    {
      name: "that protects nothing",
      laws: ["only-proof-reaches-a-process"],
      driver: driverWith(expandTree, () => ({
        pids: new Set<number>(),
        pgids: new Set<number>(),
      })),
    },
    {
      name: "that signals every group it touches",
      laws: ["signals-reach-the-tree-and-nothing-else"],
      driver: driverWith((input) => {
        const expanded = expandTree(input);
        return {
          ...expanded,
          groups: [...new Set(expanded.rows.map((entry) => entry.pgid))],
        };
      }, protectHost),
    },
    {
      name: "that forgets the members it found",
      laws: ["the-record-keeps-its-root"],
      driver: driverWith((input) => {
        const expanded = expandTree(input);
        return { ...expanded, tree: { root: input.tree.root, members: [] } };
      }, protectHost),
    },
  ],
};

oracleSuite(ORACLE);

const HOST_PARENT_PID = 2;
const HOST: readonly ProcessRow[] = [
  processRow(1, { ppid: 0, pgid: 1, start: 0 }),
  processRow(HOST_PARENT_PID, { ppid: 1, pgid: HOST_PARENT_PID, start: 1 }),
  processRow(SELF_PID, { ppid: HOST_PARENT_PID, pgid: SELF_PID, start: 1 }),
];

function everyRow(
  pidOf: number,
  { ppids, pgids }: { ppids: readonly number[]; pgids: readonly number[] },
): [string, ProcessRow][] {
  return ppids.flatMap((ppid) =>
    pgids.flatMap((pgid) =>
      [1, 2].flatMap((startedAt) =>
        [false, true].map((isZombie): [string, ProcessRow] => [
          `${String(pidOf)} under ${String(ppid)}, group ${String(pgid)}, started at ${String(startedAt)}${isZombie ? ", dead" : ""}`,
          {
            ...processRow(pidOf, { ppid, pgid, start: startedAt }),
            isZombie,
          },
        ]),
      ),
    ),
  );
}

exhaustiveSuite<History, ProcessTree, ProcessRow>(ORACLE, {
  starts: {
    "4 alone": { root: { pid: 4, startedAtSeconds: 1 }, members: [] },
    "4 alone, started later": {
      root: { pid: 4, startedAtSeconds: 2 },
      members: [],
    },
    "4 with 5": {
      root: { pid: 4, startedAtSeconds: 1 },
      members: [{ pid: 5, startedAtSeconds: 1 }],
    },
    "4 with 6, started later": {
      root: { pid: 4, startedAtSeconds: 2 },
      members: [{ pid: 6, startedAtSeconds: 2 }],
    },
    "5 with its parent 4": {
      root: { pid: 5, startedAtSeconds: 1 },
      members: [{ pid: 4, startedAtSeconds: 1 }],
    },
    "the host": {
      root: { pid: SELF_PID, startedAtSeconds: 1 },
      members: [],
    },
  },
  actions: Object.fromEntries([
    ...everyRow(4, { ppids: [1, SELF_PID], pgids: [4, HOST_PARENT_PID] }),
    ...everyRow(5, { ppids: [1, SELF_PID, 4], pgids: [5, 4, SELF_PID] }),
    ...everyRow(6, { ppids: [1, 4, 5], pgids: [6, 4, 5, HOST_PARENT_PID] }),
  ]),
  history: ({ start: tree, actions }) => ({
    table: [...HOST, ...actions],
    tree,
  }),
  admissible: ({ actions }) =>
    actions.every(
      (row, index) => index === 0 || row.pid > (actions[index - 1]?.pid ?? 0),
    ),
  state: null,
});
