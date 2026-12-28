import type {
  LoadContainer,
  LoadGroupKey,
} from "@repo/core/modules/load/domain/load.types";
import {
  type AttributeInput,
  type LoadContext,
  type LoadLane,
  LoadGroupDomainService,
  type LoadOwnerKind,
  type LoadProcessRow,
  type LoadTask,
} from "@repo/core/modules/load/domain/services/load-group/load-group.domain-service";
import {
  type Driver,
  type Observation,
  type Oracle,
  oracleSuite,
} from "@repo/core/test-utils/oracle";
import { exhaustiveSuite } from "@repo/core/test-utils/oracle-exhaustive-suite";
import * as fc from "fast-check";

type Place = "outer" | "inner" | "lane" | "beside";

type PathField = "composeWorkingDir" | "composeConfigFiles" | "bindSources";

interface StartedProcess {
  kind: "process";
  under: "outside" | "app" | "last";
  owner: { kind: LoadOwnerKind; id: string } | null;
  worksIn: Place | null;
  isContained: boolean;
}

interface StartedContainer {
  kind: "container";
  path: { field: PathField; at: Place } | null;
  port: number | null;
}

type Action = StartedContainer | StartedProcess;

interface History {
  isInnerFirst: boolean;
  actions: readonly Action[];
}

const INNER_FOLDER = "/work/a/.worktrees/inner";
const LANE_FOLDER = "/work/a.lanes/0190a3c2/parts-api";
const PATHS: Record<Place, string> = {
  outer: "/work/a",
  inner: `${INNER_FOLDER}/src`,
  lane: `${LANE_FOLDER}/src`,
  beside: "/work/ab",
};
const TASK_AT: Record<Place, string | null> = {
  outer: "task-a",
  inner: "task-inner",
  lane: "task-a",
  beside: null,
};
const OUTER: LoadTask = {
  taskId: "task-a",
  repoId: "repo-1",
  worktreePath: PATHS.outer,
  branch: null,
  ports: { base: 4300, size: 10 },
};
const INNER: LoadTask = {
  ...OUTER,
  taskId: "task-inner",
  worktreePath: INNER_FOLDER,
  ports: { base: 4310, size: 10 },
};
const LANE: LoadLane = {
  taskId: "task-a",
  worktreePath: LANE_FOLDER,
  ports: { base: 4320, size: 10 },
};
const NO_PORTS: LoadTask = {
  ...OUTER,
  taskId: "task-no-ports",
  worktreePath: "/work/none",
  ports: null,
};
const SESSION = "session-inner";
const PORTS: Readonly<Record<number, string | null>> = {
  4299: null,
  4300: "task-a",
  4309: "task-a",
  4310: "task-inner",
  4319: "task-inner",
  4320: "task-a",
  4329: "task-a",
  4330: null,
};
const INIT = 1;
const APP_ROOT = 100;
const FIRST_PID = 200;
const RUNNING = "running";
const ENDED = "ended";
const STARTED = 1000;

const APP: LoadGroupKey = { subject: "app", subjectId: "", part: "all" };

const TASK_OWNERS: readonly {
  owner: StartedProcess["owner"];
  group: LoadGroupKey | null;
}[] = [
  {
    owner: { kind: "session", id: SESSION },
    group: taskGroup("task-inner", "session"),
  },
  { owner: { kind: "session", id: "session-gone" }, group: null },
  {
    owner: { kind: "worktree", id: "task-a" },
    group: taskGroup("task-a", "script"),
  },
  { owner: { kind: "worktree", id: "task-gone" }, group: null },
  {
    owner: { kind: "worktree-files", id: "task-a" },
    group: taskGroup("task-a", "script"),
  },
];

const PLACE_OWNERS: LoadOwnerKind[] = ["terminal", "open-in", "lane-worktree"];

const APP_OWNERS: LoadOwnerKind[] = [
  "claude-code",
  "agent",
  "server",
  "git",
  "account-name",
  "problem-report",
  "load",
];

const EVERY_OWNER: StartedProcess["owner"][] = [
  null,
  ...TASK_OWNERS.map(({ owner }) => owner),
  ...[...PLACE_OWNERS, ...APP_OWNERS].map((kind) => ({ kind, id: "one" })),
];

const PLACES: Place[] = ["outer", "inner", "lane", "beside"];

const EVERY_PROCESS: StartedProcess[] = (
  ["outside", "app", "last"] as const
).flatMap((under) =>
  EVERY_OWNER.flatMap((owner) => [
    ...[null, ...PLACES].map((worksIn) => ({
      kind: "process" as const,
      under,
      owner,
      worksIn,
      isContained: false,
    })),
    {
      kind: "process" as const,
      under,
      owner,
      worksIn: "outer" as const,
      isContained: true,
    },
  ]),
);

const EVERY_CONTAINER: StartedContainer[] = [
  null,
  ...Object.keys(PORTS).map(Number),
].flatMap((port) => [
  { kind: "container" as const, path: null, port },
  ...(
    ["composeWorkingDir", "composeConfigFiles", "bindSources"] as const
  ).flatMap((field) =>
    PLACES.map((at) => ({
      kind: "container" as const,
      path: { field, at },
      port,
    })),
  ),
]);

const EVERY_ACTION: Action[] = [...EVERY_PROCESS, ...EVERY_CONTAINER];

function taskGroup(
  subjectId: string,
  part: LoadGroupKey["part"],
): LoadGroupKey {
  return { subject: "task", subjectId, part };
}

interface Placed extends StartedProcess {
  pid: number;
  chain: readonly Placed[];
  isUnderApp: boolean;
}

function processesOf({ actions }: History): Placed[] {
  const placed: Placed[] = [];
  for (const action of actions) {
    if (action.kind === "container") continue;
    const parent = action.under === "last" ? (placed.at(-1) ?? null) : null;
    const process: Placed = {
      ...action,
      pid: FIRST_PID + placed.length,
      chain: [],
      isUnderApp: action.under === "app" || parent?.isUnderApp === true,
    };
    process.chain = [process, ...(parent?.chain ?? [])];
    placed.push(process);
  }
  return placed;
}

function containersOf({ actions }: History): StartedContainer[] {
  return actions.filter((action) => action.kind === "container");
}

function groupOf({ chain, isUnderApp }: Placed): LoadGroupKey | null {
  const owners = chain.flatMap(({ owner }) => (owner === null ? [] : [owner]));
  const ofTask = TASK_OWNERS.find(({ owner }) =>
    owners.some(({ kind, id }) => kind === owner?.kind && id === owner.id),
  );
  if (ofTask !== undefined) return ofTask.group;
  const isOfPlace = owners.some(({ kind }) => PLACE_OWNERS.includes(kind));
  if (!isOfPlace && owners.length > 0) return APP;
  if (chain.some(({ isContained }) => isContained)) return null;
  const worksIn = chain
    .map((process) =>
      process.worksIn === null ? null : TASK_AT[process.worksIn],
    )
    .find((taskId) => taskId !== null);
  if (worksIn !== undefined) return taskGroup(worksIn, "other");
  return isUnderApp && !isOfPlace ? APP : null;
}

function containerGroupOf({
  path,
  port,
}: StartedContainer): LoadGroupKey | null {
  const taskId =
    (path === null ? null : TASK_AT[path.at]) ??
    (port === null ? null : (PORTS[port] ?? null));
  return taskId === null ? null : taskGroup(taskId, "container");
}

function admissible(history: History): boolean {
  return processesOf(history).every(({ chain }) => {
    const owners = chain.flatMap(({ owner }) => owner?.kind ?? []);
    const [lowest, highest] = owners;
    return (
      owners.length <= 1 ||
      (owners.length === 2 &&
        lowest !== undefined &&
        highest !== undefined &&
        APP_OWNERS.includes(lowest) &&
        !APP_OWNERS.includes(highest))
    );
  });
}

function admitted(history: History): History {
  const actions: Action[] = [];
  for (const action of history.actions) {
    if (admissible({ ...history, actions: [...actions, action] })) {
      actions.push(action);
    }
  }
  return { ...history, actions };
}

function model(history: History): Observation[] {
  return [
    {
      checkpoint: "processes",
      value: [
        [APP_ROOT, APP],
        ...processesOf(history).map((process) => [
          process.pid,
          groupOf(process),
        ]),
      ],
    },
    {
      checkpoint: "containers",
      value: containersOf(history).map((container) =>
        containerGroupOf(container),
      ),
    },
  ];
}

function contextOf({ isInnerFirst }: History): LoadContext {
  return {
    tasks: [NO_PORTS, ...(isInnerFirst ? [INNER, OUTER] : [OUTER, INNER])],
    sessionTask: new Map([[SESSION, "task-inner"]]),
    lanes: [LANE],
    appRootPid: APP_ROOT,
  };
}

function rowOf(pid: number, ppid: number): LoadProcessRow {
  return { pid, ppid, startedAtSeconds: STARTED };
}

function inputOf(history: History): AttributeInput<LoadProcessRow> {
  const processes = processesOf(history);
  const byPid = new Map(processes.map((process) => [process.pid, process]));
  return {
    snapshot: {
      rows: [
        ...processes
          .map(({ pid, chain, under }) =>
            rowOf(pid, chain[1]?.pid ?? (under === "app" ? APP_ROOT : INIT)),
          )
          .toReversed(),
        rowOf(APP_ROOT, INIT),
      ],
      owned: processes.toReversed().flatMap((root) =>
        root.owner === null
          ? []
          : [
              {
                owner: root.owner,
                members: processes
                  .filter(({ chain }) => chain.includes(root))
                  .map(({ pid }) => ({ pid, startedAtSeconds: STARTED })),
              },
            ],
      ),
    },
    context: contextOf(history),
    cwdOf: ({ pid }) => {
      const worksIn = byPid.get(pid)?.worksIn ?? null;
      return worksIn === null ? null : PATHS[worksIn];
    },
    containerOf: ({ pid }) => {
      const chain = byPid.get(pid)?.chain ?? [];
      return chain.some(({ isContained }) => isContained) ? RUNNING : ENDED;
    },
    containers: [containerOf({ path: null, port: null }, RUNNING)],
  };
}

function containerOf(
  { path, port }: Pick<StartedContainer, "path" | "port">,
  id: string,
): LoadContainer {
  const pathIn = (field: PathField): string[] =>
    path?.field === field ? [PATHS[path.at]] : [];
  return {
    id,
    composeWorkingDir: pathIn("composeWorkingDir")[0] ?? null,
    composeConfigFiles: pathIn("composeConfigFiles"),
    bindSources: ["/var/data", ...pathIn("bindSources")],
    publicPorts: port === null ? [] : [8080, port],
  };
}

type Narrowed = (
  input: AttributeInput<LoadProcessRow>,
) => AttributeInput<LoadProcessRow>;

function driverWith(narrowed: Narrowed): Driver<History> {
  const service = new LoadGroupDomainService();
  return (history, observe) => {
    const groups = service.attribute(narrowed(inputOf(history)));
    observe(
      "processes",
      [APP_ROOT, ...processesOf(history).map(({ pid }) => pid)].map((pid) => [
        pid,
        groups.get(pid) ?? null,
      ]),
    );
    const containers = containersOf(history).map((container, index) =>
      containerOf(container, `c${String(index)}`),
    );
    const containerGroups = service.containerGroups({
      containers,
      context: contextOf(history),
    });
    observe(
      "containers",
      containers.map(({ id }) => containerGroups.get(id) ?? null),
    );
  };
}

const ORACLE: Oracle<History> = {
  name: "load attribution",
  owns: [
    "packages/core/src/modules/load/domain/services/load-group/load-group.domain-service.ts",
  ],
  laws: [
    {
      id: "one-group-by-the-first-rule",
      statement:
        "a process is counted once, by the first rule that matches: the task whose session or worktree owns its tree, Verdikt for any other owner's but a terminal's, an open app's or a lane worktree's, the task of the innermost worktree, or lane worktree, it or its nearest such ancestor works in, Verdikt below the app's root, else nothing",
      authority:
        'ADR-0170: "Each process is counted in one group at most, by the first rule that matches", with the rules in order; load-group.spec "gives a process to the task of the innermost worktree it works in, whichever task comes first", "counts a process of both a terminal\'s tree and a git call\'s by where it works", "is left to its container\'s measure when its cgroup names a running container"',
    },
    {
      id: "a-container-by-its-folders-then-its-ports",
      statement:
        "a container is the task's whose worktree, or one of its lane worktrees, holds its compose folder, one of its compose files or a bind mount, else the task's whose range holds a port it publishes, else nobody's",
      authority:
        'docs/load-history.md: "A container belongs to a task when its compose folder, one of its compose files or one of its bind mounts is inside the task\'s worktree, or else when it publishes a port of the task\'s range"; Load GLOSSARY: "what a task costs to run"; ADR-0226: "A lane works in its lane worktree, on a port range of its own"',
    },
  ],
  limits:
    "An owner's tree holds every descendant of its root, as the process module lists it. Trees are not nested, except one of Verdikt's own calls below a task's or a terminal's. A reused pid, a circle of parents and a container of two worktrees are out: the spec has the first two, no source settles the third.",
  checkpoints: {
    processes: "one-group-by-the-first-rule",
    containers: "a-container-by-its-folders-then-its-ports",
  },
  histories: fc
    .record({
      isInnerFirst: fc.boolean(),
      actions: fc.array(fc.constantFrom(...EVERY_ACTION), { maxLength: 10 }),
    })
    .map(admitted),
  constructed: {
    "every process below the app, one after the other, and every container": {
      isInnerFirst: false,
      actions: EVERY_ACTION.filter(
        (action) => action.kind === "container" || action.under !== "last",
      ),
    },
    "a terminal's child that works in a worktree, and what it starts": {
      isInnerFirst: true,
      actions: [
        {
          kind: "process",
          under: "app",
          owner: { kind: "terminal", id: "one" },
          worksIn: null,
          isContained: false,
        },
        {
          kind: "process",
          under: "last",
          owner: null,
          worksIn: "inner",
          isContained: false,
        },
        {
          kind: "process",
          under: "last",
          owner: { kind: "git", id: "one" },
          worksIn: "beside",
          isContained: false,
        },
      ],
    },
  },
  model,
  driver: driverWith((input) => input),
  reach: {
    states: ["not counted", "all", "session", "script", "container", "other"],
    classify: (history) =>
      [
        ...processesOf(history).map((process) => groupOf(process)),
        ...containersOf(history).map((container) =>
          containerGroupOf(container),
        ),
      ].map((group) => group?.part ?? "not counted"),
  },
  calibrations: [
    {
      name: "a process counted without its folder",
      laws: ["one-group-by-the-first-rule"],
      driver: driverWith((input) => ({ ...input, cwdOf: () => null })),
    },
    {
      name: "a tree of its root alone",
      laws: ["one-group-by-the-first-rule"],
      driver: driverWith((input) => ({
        ...input,
        snapshot: {
          ...input.snapshot,
          owned: input.snapshot.owned.map((tree) => ({
            ...tree,
            members: tree.members.slice(0, 1),
          })),
        },
      })),
    },
  ],
};

oracleSuite(ORACLE);

exhaustiveSuite<History, boolean, Action>(ORACLE, {
  starts: { "the outer task first": false, "the inner task first": true },
  actions: Object.fromEntries(
    EVERY_ACTION.map((action) => [JSON.stringify(action), action]),
  ),
  history: ({ start, actions }) => ({ isInnerFirst: start, actions }),
  admissible: ({ start, actions }) =>
    admissible({ isInnerFirst: start, actions }),
  state: null,
});
