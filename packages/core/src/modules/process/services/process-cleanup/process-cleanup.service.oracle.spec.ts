import {
  type ExpandedTree,
  expandTree,
  LAUNCHD_PID,
  type ProcessIdentity,
  type ProcessRow,
  type ProcessTree,
  protectedProcesses,
} from "@repo/core/libs/process/process-tree";
import { LoggingService } from "@repo/core/modules/logging/logging.service";
import { InMemoryProcessRegistryAdapter } from "@repo/core/modules/process/adapters/process-registry/in-memory-process-registry.adapter";
import type {
  ProcessRegistryState,
  RegisteredProcess,
} from "@repo/core/modules/process/adapters/process-registry/process-registry.port";
import { FakeProcessAdapter } from "@repo/core/modules/process/adapters/process/fake-process.adapter";
import { ProcessCleanupService } from "@repo/core/modules/process/services/process-cleanup/process-cleanup.service";
import {
  BOOT_TIME_TOLERANCE_SECONDS,
  DEFAULT_PROCESS_TIMINGS,
} from "@repo/core/modules/process/services/process-launch/process-launch.config";
import { ProcessReaperService } from "@repo/core/modules/process/services/process-reaper/process-reaper.service";
import { FakeLoggerAdapter } from "@repo/core/test-utils/fake-adapters";
import {
  type Driver,
  type Law,
  type Observation,
  type Oracle,
  oracleSuite,
} from "@repo/core/test-utils/oracle";
import { exhaustiveSuite } from "@repo/core/test-utils/oracle-exhaustive-suite";
import * as fc from "fast-check";

interface Running extends ProcessRow {
  marker: string | null;
  cwd: string | null;
}

interface HostStart {
  isTableUnreadable: boolean;
  unkillable: readonly number[];
  reused: readonly number[];
}

interface History {
  table: readonly Running[];
  registry: Omit<ProcessRegistryState, "bootTimeSeconds">;
  bootDrift: number;
  starts: readonly HostStart[];
}

type Tamper = (port: FakeProcessAdapter) => void;

const LAWS: Law[] = [
  {
    id: "only-proof-kills",
    statement:
      "a start stops exactly what is proven its own: the recorded pid and start time, the exact marker of a listed id outside /, and the tree those hold; a reused pid, a reboot or a working directory proves nothing",
    authority:
      'ADR-0006: "Only proof kills"; ADR-0050: "a live process whose exact VERDIKT_PROCESS_ID names an intent, and whose working directory is not /, is proven ours"; ADR-0147: "only the marker still kills"; process-cleanup.service.spec.ts: "does not stop a process older than the session"',
  },
  {
    id: "a-leftover-stays-on-record",
    statement:
      "what a start could not confirm gone stays on record, with its live members, until a later start confirms it, and everything stays when the table cannot be read",
    authority:
      'process GLOSSARY "Leftover": "kept on record until it is"; process-cleanup.service.spec.ts: "keeps everything when the table cannot be read"',
  },
  {
    id: "a-working-directory-only-logs",
    statement:
      "an orphan in the folder of a process on record, started since, is kept as a suspect until it is gone, and is never stopped",
    authority:
      'ADR-0006: "A working directory never kills... it only logs a suspect"; ADR-0147: "the host counts as orphans the processes whose parent is pid 1 or any of its own ancestors"',
  },
];

const LIMITS =
  "What a tree reaches is process-tree.oracle.spec.ts's to prove, so the model uses expandTree. Signals act at once: the waits are the reaper's. A leftover that is also listed as a suspect is not observed. An intent with several unmarked parents takes the earliest as its root. A group is ours once it holds a member on record, as ADR-0006 takes it: the kernel shares a group only within a session. No descendant takes the pid of its own dead root, which process-tree.ts drops from the record.";

const SELF_PID = new FakeProcessAdapter().selfPid();
const APP_PID = 3;
const FIRST_PID = 4;
const LAST_PID = 12;
const REUSED_AT = 9;
const BOOT = 1000;
const WORKTREE = "/work/tree";

const pid = fc.integer({ min: FIRST_PID, max: LAST_PID });
const startedAtSeconds = fc.integer({ min: 1, max: 4 });
const recordedPid = fc.oneof(
  { weight: 9, arbitrary: pid },
  { weight: 1, arbitrary: fc.constant(APP_PID) },
);
const identity = fc.record({ pid: recordedPid, startedAtSeconds });
const entryCwd = fc.constantFrom(WORKTREE, "/work", "/else", "/");
const owner = fc.constant({ kind: "session" as const, id: "session-1" });

const histories: fc.Arbitrary<History> = fc
  .record({
    drawn: fc.uniqueArray(
      fc.record({
        pid,
        ppid: fc.oneof(fc.constantFrom(LAUNCHD_PID, APP_PID), pid),
        pgid: fc.oneof(fc.constantFrom(null, APP_PID), pid),
        startedAtSeconds,
        isZombie: fc.oneof(
          { weight: 5, arbitrary: fc.constant(false) },
          { weight: 1, arbitrary: fc.constant(true) },
        ),
        marker: fc.constantFrom(null, "old-0", "old-1", "new-0", "stranger"),
        cwd: fc.constantFrom(
          null,
          "/",
          WORKTREE,
          `${WORKTREE}/sub`,
          `${WORKTREE}-other`,
          "/else",
        ),
      }),
      { selector: (row) => row.pid, maxLength: 9 },
    ),
    recorded: fc.array(
      fc.record({
        owner,
        cwd: entryCwd,
        tree: fc.record({
          root: identity,
          members: fc.array(identity, { maxLength: 2 }),
        }),
      }),
      { maxLength: 2 },
    ),
    intents: fc.array(fc.record({ owner, cwd: entryCwd }), { maxLength: 1 }),
    suspects: fc.uniqueArray(
      fc.record({
        pid,
        startedAtSeconds,
        command: fc.constant(null),
        cwd: fc.constant(WORKTREE),
      }),
      { selector: (suspect) => suspect.pid, maxLength: 2 },
    ),
    bootDrift: fc.oneof(
      { weight: 6, arbitrary: fc.constant(0) },
      {
        weight: 1,
        arbitrary: fc.constantFrom(
          BOOT_TIME_TOLERANCE_SECONDS,
          -BOOT_TIME_TOLERANCE_SECONDS,
          BOOT_TIME_TOLERANCE_SECONDS + 1,
        ),
      },
    ),
    starts: fc.array(
      fc.record({
        isTableUnreadable: fc.oneof(
          { weight: 4, arbitrary: fc.constant(false) },
          { weight: 1, arbitrary: fc.constant(true) },
        ),
        unkillable: fc.uniqueArray(pid, { maxLength: 2 }),
        reused: fc.uniqueArray(pid, { maxLength: 2 }),
      }),
      { minLength: 1, maxLength: 3 },
    ),
  })
  .map(({ drawn, recorded, intents, suspects, bootDrift, starts }) => {
    const zombies = new Set(
      drawn.filter((row) => row.isZombie).map((row) => row.pid),
    );
    const reusedRoots = new Set(
      drawn
        .filter((row) =>
          recorded.some(
            ({ tree: { root } }) =>
              row.pid === root.pid &&
              row.startedAtSeconds !== root.startedAtSeconds,
          ),
        )
        .map((row) => row.pid),
    );
    return {
      table: drawn.map((row) => ({
        ...row,
        marker: reusedRoots.has(row.pid) ? null : row.marker,
        ppid:
          row.ppid < row.pid &&
          !zombies.has(row.ppid) &&
          !reusedRoots.has(row.pid)
            ? row.ppid
            : LAUNCHD_PID,
        pgid:
          row.pgid === null ||
          reusedRoots.has(row.pgid) ||
          reusedRoots.has(row.pid)
            ? row.pid
            : row.pgid,
      })),
      registry: {
        processes: recorded.map((entry, index) => ({
          id: `old-${String(index)}`,
          ...entry,
          tree: {
            root: entry.tree.root,
            members: entry.tree.members.filter(
              (member) => member.pid !== entry.tree.root.pid,
            ),
          },
        })),
        intents: intents.map((entry, index) => ({
          id: `new-${String(index)}`,
          ...entry,
        })),
        suspects,
      },
      bootDrift,
      starts,
    };
  });

function hostRows(selfPid: number): Running[] {
  const row = {
    isZombie: false,
    startedAtSeconds: 4,
    marker: "old-0",
    cwd: WORKTREE,
  };
  return [
    { ...row, pid: LAUNCHD_PID, ppid: 0, pgid: LAUNCHD_PID },
    { ...row, pid: APP_PID, ppid: LAUNCHD_PID, pgid: APP_PID },
    { ...row, pid: selfPid, ppid: APP_PID, pgid: APP_PID },
  ];
}

function reuse(
  table: readonly Running[],
  pids: readonly number[],
): readonly Running[] {
  return table.map((row) =>
    pids.includes(row.pid)
      ? {
          pid: row.pid,
          ppid: LAUNCHD_PID,
          pgid: row.pid,
          startedAtSeconds: REUSED_AT,
          isZombie: false,
          marker: null,
          cwd: "/else",
        }
      : { ...row, ppid: pids.includes(row.ppid) ? LAUNCHD_PID : row.ppid },
  );
}

function named(identities: readonly ProcessIdentity[]): string[] {
  return [
    ...new Set(
      identities.map(
        (row) => `${String(row.pid)}@${String(row.startedAtSeconds)}`,
      ),
    ),
  ].toSorted();
}

function recordOf(
  state: Omit<ProcessRegistryState, "bootTimeSeconds">,
): unknown {
  return {
    processes: state.processes
      .map(({ id, tree }) => ({
        id,
        root: named([tree.root]),
        members: named(tree.members),
      }))
      .toSorted((a, b) => a.id.localeCompare(b.id)),
    intents: state.intents.map(({ id }) => id),
  };
}

function suspectsOf(
  state: Omit<ProcessRegistryState, "bootTimeSeconds">,
): string[] {
  const leftovers = new Set(
    named(state.processes.flatMap(({ tree }) => [tree.root, ...tree.members])),
  );
  return state.suspects
    .map((suspect) => named([suspect]).join(""))
    .filter((name) => !leftovers.has(name))
    .toSorted();
}

function reachOf(table: readonly Running[], tree: ProcessTree): ExpandedTree {
  return expandTree({
    rows: table,
    tree,
    protection: protectedProcesses(table, SELF_PID),
  });
}

function isInside(path: string, folder: string): boolean {
  return folder !== "/" && `${path}/`.startsWith(`${folder}/`);
}

function provenTrees(
  table: readonly Running[],
  { processes, intents }: Pick<ProcessRegistryState, "processes" | "intents">,
): RegisteredProcess[] {
  const host = protectedProcesses(table, SELF_PID).pids;
  const carrying = (id: string): Running[] =>
    table.filter(
      (row) =>
        row.marker === id &&
        row.cwd !== "/" &&
        !row.isZombie &&
        !host.has(row.pid),
    );
  return [
    ...processes.map((entry) => ({
      ...entry,
      tree: {
        root: entry.tree.root,
        members: [
          ...entry.tree.members,
          ...carrying(entry.id).filter(
            (row) => row.startedAtSeconds >= entry.tree.root.startedAtSeconds,
          ),
        ],
      },
    })),
    ...intents.flatMap((intent) => {
      const members = carrying(intent.id);
      const [root] = members
        .filter((row) => members.every((other) => other.pid !== row.ppid))
        .toSorted((a, b) => a.startedAtSeconds - b.startedAtSeconds);
      return root === undefined ? [] : [{ ...intent, tree: { root, members } }];
    }),
  ];
}

function isOrphan({ ppid }: Running): boolean {
  return ppid === LAUNCHD_PID || ppid === APP_PID;
}

interface World {
  table: readonly Running[];
  registry: Omit<ProcessRegistryState, "bootTimeSeconds">;
}

function withoutKilled(
  table: readonly Running[],
  killed: ReadonlySet<number>,
): Running[] {
  return table
    .filter((row) => !killed.has(row.pid))
    .map((row) => ({
      ...row,
      ppid: killed.has(row.ppid) ? LAUNCHD_PID : row.ppid,
    }));
}

function afterReap(
  {
    table,
    entries,
  }: { table: readonly Running[]; entries: RegisteredProcess[] },
  unkillable: readonly number[],
): { table: readonly Running[]; entries: RegisteredProcess[] } {
  let left = table;
  let live = entries;
  for (const isSignalled of [true, true, false]) {
    const reached = live.flatMap((entry) => {
      const { rows, tree } = reachOf(left, entry.tree);
      return rows.length === 0 ? [] : [{ rows, entry: { ...entry, tree } }];
    });
    live = reached.map(({ entry }) => entry);
    if (isSignalled) {
      left = withoutKilled(
        left,
        new Set(
          reached
            .flatMap(({ rows }) => rows.map((row) => row.pid))
            .filter((at) => !unkillable.includes(at)),
        ),
      );
    }
  }
  return { table: left, entries: live };
}

function afterStart(
  { table, registry }: World,
  { isTableUnreadable, unkillable }: HostStart,
): World {
  if (isTableUnreadable) return { table, registry };
  const proven = provenTrees(table, registry);
  const left = afterReap({ table, entries: proven }, unkillable);
  const held = new Set([
    ...protectedProcesses(table, SELF_PID).pids,
    ...proven.flatMap(({ tree }) =>
      reachOf(left.table, tree).rows.map((row) => row.pid),
    ),
  ]);
  return {
    table: left.table,
    registry: {
      processes: left.entries,
      intents: [],
      suspects: left.table.flatMap((row) => {
        const isKnown = registry.suspects.some(
          (suspect) =>
            suspect.pid === row.pid &&
            suspect.startedAtSeconds === row.startedAtSeconds,
        );
        const isFresh =
          isOrphan(row) &&
          !held.has(row.pid) &&
          proven.some(
            ({ tree, cwd }) =>
              row.cwd !== null &&
              isInside(row.cwd, cwd) &&
              row.startedAtSeconds >= tree.root.startedAtSeconds,
          );
        return !row.isZombie && (isKnown || isFresh)
          ? [
              {
                pid: row.pid,
                startedAtSeconds: row.startedAtSeconds,
                command: null,
                cwd: row.cwd ?? WORKTREE,
              },
            ]
          : [];
      }),
    },
  };
}

function worldsOf({ table, registry, bootDrift, starts }: History): World[] {
  const isSameBoot = Math.abs(bootDrift) <= BOOT_TIME_TOLERANCE_SECONDS;
  let world: World = {
    table: [...hostRows(SELF_PID), ...table],
    registry: isSameBoot
      ? registry
      : { processes: [], intents: [], suspects: [] },
  };
  return starts.map((start) => {
    world = afterStart(
      { ...world, table: reuse(world.table, start.reused) },
      start,
    );
    return world;
  });
}

function put(port: FakeProcessAdapter, table: readonly Running[]): void {
  port.rows.splice(0, port.rows.length);
  port.details.clear();
  for (const { marker, cwd, ...row } of table) {
    port.rows.push(row);
    port.details.set(row.pid, { command: null, marker, cwd });
  }
}

function tableOf(port: FakeProcessAdapter): Running[] {
  return port.rows.map((row) => {
    const { marker, cwd } = port.inspect(row.pid);
    return { ...row, marker, cwd };
  });
}

function obeySignals(port: FakeProcessAdapter): void {
  port.signal = (target, signal) => {
    port.signals.push({ target, signal });
    const hit = port.rows.filter(
      (row) =>
        !row.isZombie &&
        ("pid" in target ? row.pid === target.pid : row.pgid === target.pgid),
    );
    for (const { pid: at } of hit) {
      if (port.unkillable.has(at)) continue;
      port.remove(at);
      for (const row of port.rows) {
        if (row.ppid === at) row.ppid = LAUNCHD_PID;
      }
    }
    return hit.length === 0 ? "gone" : "sent";
  };
}

function driverWith(tamper: Tamper): Driver<History> {
  return async ({ table, registry, bootDrift, starts }, observe) => {
    const port = new FakeProcessAdapter();
    const logger = new LoggingService(new FakeLoggerAdapter());
    port.bootTime = BOOT;
    put(port, [...hostRows(SELF_PID), ...table]);
    obeySignals(port);
    tamper(port);
    const saved = new InMemoryProcessRegistryAdapter({
      bootTimeSeconds: BOOT + bootDrift,
      ...structuredClone(registry),
    });
    const reaper = new ProcessReaperService(port, {
      ...DEFAULT_PROCESS_TIMINGS,
      killWaitMs: 0,
      pollMs: 0,
    });
    for (const start of starts) {
      put(port, reuse(tableOf(port), start.reused));
      port.unkillable.clear();
      for (const at of start.unkillable) port.unkillable.add(at);
      port.tableFailure = start.isTableUnreadable ? "no table" : null;
      const cleanup = new ProcessCleanupService(port, saved, reaper, logger);
      const previous = cleanup.previousRegistry();
      if (previous !== null) {
        const { unconfirmed, ...rest } = await cleanup.clean({
          ...previous,
          reap: reaper.optionsOf(0),
        });
        saved.write({ bootTimeSeconds: BOOT, processes: unconfirmed, ...rest });
        observe("running", named(port.rows));
        observe("record", recordOf({ processes: unconfirmed, ...rest }));
        observe("suspects", suspectsOf({ processes: unconfirmed, ...rest }));
      }
    }
  };
}

function statesOf(history: History): string[] {
  const states = new Set<string>();
  if (Math.abs(history.bootDrift) > BOOT_TIME_TOLERANCE_SECONDS) {
    states.add("rebooted");
  }
  let before: World = {
    table: [...hostRows(SELF_PID), ...history.table],
    registry: history.registry,
  };
  worldsOf(history).forEach((world, index) => {
    const left = named(world.table);
    if (named(before.table).some((name) => !left.includes(name))) {
      states.add("something stopped");
    }
    if (world.registry.processes.length > 0) states.add("a leftover");
    if (world.registry.suspects.length > 0) states.add("a suspect");
    if (
      index > 0 &&
      before.registry.processes.length > 0 &&
      world.registry.processes.length === 0
    ) {
      states.add("a leftover confirmed gone by a later start");
    }
    before = world;
  });
  if (
    history.registry.processes.some(({ tree }) =>
      history.table.some(
        (row) =>
          row.pid === tree.root.pid &&
          row.startedAtSeconds !== tree.root.startedAtSeconds,
      ),
    )
  ) {
    states.add("a recorded pid reused");
  }
  return [...states, "started"];
}

const ONE_START = [{ isTableUnreadable: false, unkillable: [], reused: [] }];
const OWNER = { kind: "session" as const, id: "session-1" };

function running(
  at: number,
  { ppid, start, marker }: { ppid: number; start: number; marker: string },
): Running {
  return {
    pid: at,
    ppid,
    pgid: at,
    startedAtSeconds: start,
    isZombie: false,
    marker,
    cwd: "/else",
  };
}

const ORACLE: Oracle<History> = {
  name: "start-up cleanup",
  owns: [
    "packages/core/src/modules/process/services/process-cleanup/process-cleanup.service.ts",
  ],
  laws: LAWS,
  limits: LIMITS,
  checkpoints: {
    running: "only-proof-kills",
    record: "a-leftover-stays-on-record",
    suspects: "a-working-directory-only-logs",
  },
  histories,
  constructed: {
    "an intent's process that cannot be stopped, with its marked child": {
      table: [
        running(5, { ppid: LAUNCHD_PID, start: 2, marker: "new-0" }),
        running(6, { ppid: 5, start: 2, marker: "new-0" }),
        running(7, { ppid: LAUNCHD_PID, start: 1, marker: "new-0" }),
      ],
      registry: {
        processes: [],
        intents: [{ id: "new-0", owner: OWNER, cwd: WORKTREE }],
        suspects: [],
      },
      bootDrift: 0,
      starts: [
        { isTableUnreadable: false, unkillable: [5, 6, 7], reused: [] },
        ...ONE_START,
      ],
    },
    "a leftover whose pid went to another program before the next start": {
      table: [running(5, { ppid: LAUNCHD_PID, start: 2, marker: "old-0" })],
      registry: {
        processes: [
          {
            id: "old-0",
            owner: OWNER,
            cwd: WORKTREE,
            tree: { root: { pid: 5, startedAtSeconds: 2 }, members: [] },
          },
        ],
        intents: [],
        suspects: [],
      },
      bootDrift: 0,
      starts: [
        { isTableUnreadable: false, unkillable: [5], reused: [] },
        { isTableUnreadable: false, unkillable: [], reused: [5] },
      ],
    },
  },
  model: (history) =>
    worldsOf(history).flatMap(({ table, registry }): Observation[] => [
      { checkpoint: "running", value: named(table) },
      { checkpoint: "record", value: recordOf(registry) },
      { checkpoint: "suspects", value: suspectsOf(registry) },
    ]),
  driver: driverWith(() => {}),
  reach: {
    states: [
      "started",
      "rebooted",
      "something stopped",
      "a leftover",
      "a suspect",
      "a leftover confirmed gone by a later start",
      "a recorded pid reused",
    ],
    classify: statesOf,
  },
  calibrations: [
    {
      name: "that takes a working directory for a proof",
      laws: ["only-proof-kills"],
      driver: driverWith((port) => {
        const inspect = port.inspect.bind(port);
        port.inspect = (at) => {
          const details = inspect(at);
          return details.cwd === WORKTREE
            ? { ...details, marker: "old-0" }
            : details;
        };
      }),
    },
    {
      name: "that forgets a process as soon as it is signalled",
      laws: ["a-leftover-stays-on-record"],
      driver: driverWith((port) => {
        const signal = port.signal.bind(port);
        const signalled = new Set<number>();
        port.signal = (target, sent) => {
          for (const row of port.rows) {
            if (
              "pid" in target
                ? row.pid === target.pid
                : row.pgid === target.pgid
            ) {
              signalled.add(row.pid);
            }
          }
          return signal(target, sent);
        };
        port.readTable = () =>
          port.tableFailure === null
            ? Promise.resolve(
                port.rows.filter((row) => !signalled.has(row.pid)),
              )
            : Promise.reject(new Error(port.tableFailure));
      }),
    },
    {
      name: "that never reads a working directory",
      laws: ["a-working-directory-only-logs"],
      driver: driverWith((port) => {
        const inspect = port.inspect.bind(port);
        port.inspect = (at) => {
          const details = inspect(at);
          return { ...details, cwd: details.cwd === "/" ? "/" : null };
        };
      }),
    },
  ],
};

oracleSuite(ORACLE);

interface Placed {
  place: number;
  row: Running;
}

type Move = Placed | HostStart;

function rowAt(at: number, change: Partial<Running>): Running {
  return {
    ...running(at, { ppid: LAUNCHD_PID, start: 2, marker: "stranger" }),
    marker: null,
    ...change,
  };
}

const ROWS: readonly Readonly<Record<string, Running>>[] = [
  {
    "5, the root": rowAt(5, { marker: "old-0" }),
    "5, the root, its marker unread": rowAt(5, {}),
    "5, the root, dead": rowAt(5, { isZombie: true }),
    "5, its pid reused": rowAt(5, { startedAtSeconds: 3 }),
  },
  {
    "6, a child in the group": rowAt(6, { ppid: 5, pgid: 5 }),
    "6, a child in a group of its own": rowAt(6, { ppid: 5 }),
    "6, an orphan in the group": rowAt(6, { pgid: 5 }),
    "6, older than the root in the group": rowAt(6, {
      pgid: 5,
      startedAtSeconds: 1,
    }),
    "6, a marked orphan": rowAt(6, { marker: "old-0" }),
    "6, a marked orphan, older than the root": rowAt(6, {
      marker: "old-0",
      startedAtSeconds: 1,
    }),
    "6, a marked orphan in /": rowAt(6, { marker: "old-0", cwd: "/" }),
  },
  {
    "7, the process of an intent": rowAt(7, { marker: "new-0" }),
    "7, the process of an intent, in /": rowAt(7, {
      marker: "new-0",
      cwd: "/",
    }),
    "7, a marked process below 6": rowAt(7, { marker: "new-0", ppid: 6 }),
  },
  {
    "8, an orphan in the folder": rowAt(8, { cwd: `${WORKTREE}/sub` }),
    "8, an orphan in the folder, older": rowAt(8, {
      cwd: WORKTREE,
      startedAtSeconds: 1,
    }),
    "8, a child of the app in the folder": rowAt(8, {
      cwd: WORKTREE,
      ppid: APP_PID,
    }),
    "8, an orphan beside the folder": rowAt(8, { cwd: `${WORKTREE}-other` }),
    "8, below 7 in the folder": rowAt(8, { cwd: WORKTREE, ppid: 7 }),
  },
];

const HOST_STARTS: Readonly<Record<string, HostStart>> = {
  start: { isTableUnreadable: false, unkillable: [], reused: [] },
  "start, the table unreadable": {
    isTableUnreadable: true,
    unkillable: [],
    reused: [],
  },
  "start, 5 cannot be stopped": {
    isTableUnreadable: false,
    unkillable: [5],
    reused: [],
  },
  "start, nothing can be stopped": {
    isTableUnreadable: false,
    unkillable: [5, 6, 7, 8],
    reused: [],
  },
  "start, the pid of 5 reused": {
    isTableUnreadable: false,
    unkillable: [],
    reused: [5],
  },
  "start, the pid of 8 reused": {
    isTableUnreadable: false,
    unkillable: [],
    reused: [8],
  },
};

const RECORDED: RegisteredProcess = {
  id: "old-0",
  owner: OWNER,
  cwd: WORKTREE,
  tree: { root: { pid: 5, startedAtSeconds: 2 }, members: [] },
};

const NOTHING_KNOWN: History["registry"] = {
  processes: [],
  intents: [],
  suspects: [],
};

function isPlaced(move: Move): move is Placed {
  return "place" in move;
}

function isWellFormed(moves: readonly Move[]): boolean {
  const firstStart = moves.findIndex((move) => !isPlaced(move));
  const placed = moves.filter(isPlaced);
  const rows = new Map(placed.map(({ row }) => [row.pid, row]));
  return (
    (firstStart === -1 || firstStart === placed.length) &&
    placed.every(({ place, row }, index) => {
      const parent = rows.get(row.ppid) ?? null;
      const leader = rows.get(row.pgid) ?? null;
      return (
        (index === 0 || place > (placed[index - 1]?.place ?? place)) &&
        (row.ppid <= APP_PID || (parent !== null && !parent.isZombie)) &&
        [parent, leader].every(
          (other) =>
            other === null ||
            other === row ||
            other.pid !== RECORDED.tree.root.pid ||
            other.startedAtSeconds === RECORDED.tree.root.startedAtSeconds,
        )
      );
    })
  );
}

exhaustiveSuite<History, Omit<History, "table" | "starts">, Move>(ORACLE, {
  starts: {
    "a process on record": {
      registry: { ...NOTHING_KNOWN, processes: [RECORDED] },
      bootDrift: 0,
    },
    "a process on record with a member": {
      registry: {
        ...NOTHING_KNOWN,
        processes: [
          {
            ...RECORDED,
            tree: {
              ...RECORDED.tree,
              members: [{ pid: 6, startedAtSeconds: 2 }],
            },
          },
        ],
      },
      bootDrift: 0,
    },
    "a process on record and an intent": {
      registry: {
        ...NOTHING_KNOWN,
        processes: [RECORDED],
        intents: [{ id: "new-0", owner: OWNER, cwd: WORKTREE }],
      },
      bootDrift: 0,
    },
    "a suspect": {
      registry: {
        ...NOTHING_KNOWN,
        suspects: [
          { pid: 8, startedAtSeconds: 2, command: null, cwd: WORKTREE },
        ],
      },
      bootDrift: 0,
    },
    "a process on record, the clock drifted": {
      registry: { ...NOTHING_KNOWN, processes: [RECORDED] },
      bootDrift: BOOT_TIME_TOLERANCE_SECONDS,
    },
    "a process on record, before a reboot": {
      registry: { ...NOTHING_KNOWN, processes: [RECORDED] },
      bootDrift: BOOT_TIME_TOLERANCE_SECONDS + 1,
    },
  },
  actions: {
    ...Object.fromEntries(
      ROWS.flatMap((options, place) =>
        Object.entries(options).map(([name, row]) => [name, { place, row }]),
      ),
    ),
    ...HOST_STARTS,
  },
  history: ({ start, actions }) => ({
    ...start,
    table: actions.filter(isPlaced).map(({ row }) => row),
    starts: [
      ...actions.filter((move): move is HostStart => !isPlaced(move)),
      ...ONE_START,
    ],
  }),
  admissible: ({ actions }) => isWellFormed(actions),
  state: null,
});
