import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import {
  MEMBER_TASK_REPOSITORY,
  type MemberTaskRepositoryPort,
} from "@repo/core/modules/team/database/member-task/member-task.repository.port";
import { MemberTaskAggregate } from "@repo/core/modules/team/domain/member-task/member-task.aggregate";
import { SyncWindowDomainService } from "@repo/core/modules/team/domain/services/sync-window/sync-window.domain-service";
import {
  type Driver,
  type Law,
  type Observation,
  type Oracle,
  oracleSuite,
} from "@repo/core/test-utils/oracle";
import { exhaustiveSuite } from "@repo/core/test-utils/oracle-exhaustive-suite";
import {
  bootTeam,
  holdBackgroundCopies,
  type TeamBed,
  theirDocument,
  theirTask,
  theirTaskId,
} from "@repo/core/test-utils/team-testing";
import * as fc from "fast-check";
import { afterAll, vi } from "vitest";

type TaskChange = "rename" | "turn" | "archive" | "unarchive" | "delete";

type Action =
  | { kind: "task"; task: number; change: TaskChange }
  | { kind: "document"; document: number; gone: boolean }
  | { kind: "days"; count: number }
  | { kind: "pull"; page: number }
  | { kind: "again" };

type History = Action[];

const TASKS = 3;
const DOCUMENTS = 4;
const DAY_MS = 24 * 60 * 60 * 1000;
const WINDOW_MS = 30 * DAY_MS;
const STEP_MS = 1000;
const STARTED = Date.UTC(2026, 0, 1);
const RUNS = 60;

const LAWS: Law[] = [
  {
    id: "mirrors-the-window",
    statement:
      "once every row is pulled, this device holds each task of the other members that is not deleted and is live or archived less than 30 days ago, with each of its live documents, as the server last handed them, however the rows were split and ordered into pages",
    authority:
      'team GLOSSARY: "keeps on this device what the other members of its organisation share: their tasks and the documents of those tasks, as the server last handed them, within the Sync window", "a document pulled before its task is kept and read only once the task is there", "whether a task came back into it so the pull starts over (ADR-0104)"',
  },
  {
    id: "names-every-task-that-changed",
    statement:
      "each task whose title, state, archive or documents a page changed on this device is said touched or dropped",
    authority:
      'team GLOSSARY: "It says which tasks changed, which left the window"',
  },
  {
    id: "a-page-applied-twice-changes-nothing",
    statement:
      "the last page applied again touches no task, asks for no new pull and leaves the mirror as it is",
    authority: 'team GLOSSARY: "so a page applied twice changes nothing"',
  },
  {
    id: "passes-out-of-the-window",
    statement:
      "a day later or more, the tasks whose archive crossed the window since they were pulled leave this device, and no other",
    authority:
      'team GLOSSARY: "TeamService.passed takes out, at most once a day, the tasks whose archive crossed the window since they were pulled"',
  },
];

const LIMITS =
  "One organisation, a document never changes task, a deleted task never comes back, and the pull hands every changed row in the order it last changed. An archive exactly 30 days old and a row that cannot be read are covered by plain tests.";

const histories: fc.Arbitrary<History> = fc.array(
  fc.oneof(
    {
      weight: 4,
      arbitrary: fc.record({
        kind: fc.constant("task" as const),
        task: fc.nat(TASKS - 1),
        change: fc.constantFrom<TaskChange>(
          "rename",
          "rename",
          "turn",
          "archive",
          "archive",
          "unarchive",
          "delete",
        ),
      }),
    },
    {
      weight: 4,
      arbitrary: fc.record({
        kind: fc.constant("document" as const),
        document: fc.nat(DOCUMENTS - 1),
        gone: fc.boolean(),
      }),
    },
    fc.record({
      kind: fc.constant("days" as const),
      count: fc.constantFrom(1, 16, 31),
    }),
    {
      weight: 4,
      arbitrary: fc.record({
        kind: fc.constant("pull" as const),
        page: fc.integer({ min: 1, max: 4 }),
      }),
    },
    fc.record({ kind: fc.constant("again" as const) }),
  ),
  { maxLength: 18, size: "max" },
);

interface TaskRow {
  title: string;
  state: "on" | "off";
  archivedAt: number | null;
  deleted: boolean;
  at: number;
}

interface DocumentRow {
  deleted: boolean;
  at: number;
}

class Rows {
  public readonly tasks = new Map<number, TaskRow>();
  public readonly documents = new Map<number, DocumentRow>();
  public now = STARTED;

  public apply(action: Action): void {
    this.now += STEP_MS;
    if (action.kind === "days") this.now += action.count * DAY_MS;
    if (action.kind === "document") {
      this.documents.set(action.document, {
        deleted: action.gone,
        at: this.now,
      });
    }
    if (action.kind === "task") this.change(action.task, action.change);
  }

  private change(task: number, change: TaskChange): void {
    const row = this.tasks.get(task) ?? {
      title: "new",
      state: "on",
      archivedAt: null,
      deleted: false,
      at: this.now,
    };
    if (row.deleted) return;
    this.tasks.set(task, {
      title: change === "rename" ? `title-${String(this.now)}` : row.title,
      state: change === "turn" && row.state === "on" ? "off" : "on",
      archivedAt:
        change === "archive"
          ? this.now
          : change === "unarchive"
            ? null
            : row.archivedAt,
      deleted: change === "delete",
      at: this.now,
    });
  }

  public changedSince(at: number): { task?: number; document?: number }[] {
    return [
      ...[...this.tasks].map(([task, row]) => ({ row, key: { task } })),
      ...[...this.documents].map(([document, row]) => ({
        row,
        key: { document },
      })),
    ]
      .filter(({ row }) => row.at > at)
      .toSorted((left, right) => left.row.at - right.row.at)
      .map(({ key }) => key);
  }
}

type Mirror = Record<string, unknown>;

function mirrorOf(rows: Rows): Mirror {
  return Object.fromEntries(
    [...rows.tasks]
      .filter(
        ([, { deleted, archivedAt }]) =>
          !deleted &&
          (archivedAt === null || rows.now - archivedAt < WINDOW_MS),
      )
      .toSorted(([left], [right]) => left - right)
      .map(([task, row]) => [
        String(task),
        {
          title: row.title,
          state: row.state,
          archivedAt: row.archivedAt,
          documents: [...rows.documents]
            .filter(
              ([document, { deleted }]) =>
                document % TASKS === task && !deleted,
            )
            .toSorted(([left], [right]) => left - right)
            .map(([document, { at }]) => [document, at]),
        },
      ]),
  );
}

interface Simulation {
  observations: Observation[];
  states: string[];
}

function simulate(history: History): Simulation {
  const rows = new Rows();
  const observations: Observation[] = [];
  const states: string[] = [];
  let pulled = -1;
  let mirrored = new Map<number, number | null>();
  let landed = new Set<number>();
  for (const action of history) {
    rows.apply(action);
    if (action.kind === "days") {
      const passed = [...mirrored]
        .filter(([, at]) => at !== null && rows.now - at >= WINDOW_MS)
        .map(([task]) => task)
        .toSorted((left, right) => left - right);
      for (const task of passed) mirrored.delete(task);
      if (passed.length > 0) states.push("a task passed out of the window");
      observations.push({ checkpoint: "passed", value: passed });
    }
    if (action.kind === "again" && pulled >= 0) {
      states.push("applied a page twice");
      observations.push({ checkpoint: "again", value: true });
    }
    if (action.kind === "pull") {
      const changed = rows.changedSince(pulled);
      if (changed.length > action.page) states.push("pulled several pages");
      for (const { task, document } of changed) {
        const row = task === undefined ? undefined : rows.tasks.get(task);
        if (row?.deleted === true) states.push("pulled a deleted task");
        if (document !== undefined && !rows.tasks.has(document % TASKS)) {
          states.push("pulled a document before its task");
        }
      }
      pulled = rows.now;
      const before = landed;
      mirrored = new Map(
        Object.keys(mirrorOf(rows)).map((task) => [
          Number(task),
          rows.tasks.get(Number(task))?.archivedAt ?? null,
        ]),
      );
      landed = new Set([...before, ...mirrored.keys()]);
      for (const [task, row] of rows.tasks) {
        if (!mirrored.has(task) && !row.deleted) {
          states.push("left a task out of the window");
        }
      }
      observations.push(
        { checkpoint: "unnamed", value: [] },
        { checkpoint: "mirror", value: mirrorOf(rows) },
      );
    }
  }
  return { observations, states };
}

function iso(at: number): string {
  return new Date(at).toISOString();
}

interface MirrorBed {
  bed: TeamBed;
  directory: string;
}

let booted: Promise<MirrorBed> | null = null;
let runs = 0;

async function boot(): Promise<MirrorBed> {
  const directory = await mkdtemp(join(tmpdir(), "verdikt-mirror-oracle-"));
  const bed = await bootTeam({ directory });
  holdBackgroundCopies(bed.module);
  return { bed, directory };
}

afterAll(async () => {
  if (booted === null) return;
  const { bed, directory } = await booted;
  await bed.module.close();
  await rm(directory, { recursive: true, force: true });
});

const driver: Driver<History> = async (history, observe) => {
  booted ??= boot();
  const { bed } = await booted;
  const memberTasks = bed.module.get<symbol, MemberTaskRepositoryPort>(
    MEMBER_TASK_REPOSITORY,
  );
  runs += 1;
  const run = runs;
  const orgId = `org-${String(run)}`;
  const idOf = (task: number): string => theirTaskId(run * TASKS + task);
  const taskOf = new Map(
    Array.from({ length: TASKS }, (_, task) => [idOf(task), task]),
  );
  const rows = new Rows();

  const mirror = async (): Promise<Mirror> =>
    Object.fromEntries(
      (await memberTasks.findByIds(orgId, [...taskOf.keys()])).map((task) => [
        String(taskOf.get(task.id)),
        {
          title: task.title,
          state: task.state,
          archivedAt: task.archivedAt?.getTime() ?? null,
          documents: task.documents.map(({ path, updatedAt }) => [
            Number(path.slice(0, 1)),
            updatedAt.getTime(),
          ]),
        },
      ]),
    );

  const pageOf = (keys: { task?: number; document?: number }[]) => ({
    orgId,
    tasks: keys.flatMap(({ task }) => {
      const row = task === undefined ? undefined : rows.tasks.get(task);
      return task === undefined || row === undefined
        ? []
        : [
            theirTask(run * TASKS + task, {
              title: row.title,
              state: row.state,
              archivedAt: row.archivedAt === null ? null : iso(row.archivedAt),
              deletedAt: row.deleted ? iso(row.at) : null,
              updatedAt: iso(row.at),
            }),
          ];
    }),
    documents: keys.flatMap(({ document }) => {
      const row =
        document === undefined ? undefined : rows.documents.get(document);
      return document === undefined || row === undefined
        ? []
        : [
            theirDocument(run * DOCUMENTS + document, {
              taskId: idOf(document % TASKS),
              path: `${String(document)}.md`,
              contentHash: `hash-${String(row.at)}`,
              updatedAt: iso(row.at),
              deletedAt: row.deleted ? iso(row.at) : null,
            }),
          ];
    }),
  });

  let cursor = -1;
  let last: ReturnType<typeof pageOf> | null = null;
  const unnamed = new Set<number>();
  const pull = async (size: number): Promise<void> => {
    let from = cursor;
    for (;;) {
      const keys = rows.changedSince(from);
      let startsOver = false;
      for (let start = 0; start < keys.length; start += size) {
        last = pageOf(keys.slice(start, start + size));
        const before = await mirror();
        const { touched, dropped, replay } = await bed.team.applyRemote(last);
        const after = await mirror();
        for (const [id, task] of taskOf) {
          const changed =
            JSON.stringify(before[task]) !== JSON.stringify(after[task]);
          if (changed && !touched.has(id) && !dropped.has(id)) {
            unnamed.add(task);
          }
        }
        startsOver ||= replay;
      }
      if (!startsOver) break;
      from = -1;
    }
    cursor = rows.now;
  };

  for (const action of history) {
    rows.apply(action);
    bed.clock.set(new Date(rows.now));
    if (action.kind === "days") {
      const passed = await bed.team.passed(orgId);
      observe(
        "passed",
        [...passed]
          .map((id) => taskOf.get(id) ?? -1)
          .toSorted((left, right) => left - right),
      );
    }
    if (action.kind === "again" && cursor >= 0) {
      const before = await mirror();
      const applied = last === null ? null : await bed.team.applyRemote(last);
      observe(
        "again",
        applied === null ||
          (applied.touched.size === 0 &&
            !applied.replay &&
            JSON.stringify(before) === JSON.stringify(await mirror())),
      );
    }
    if (action.kind === "pull") {
      unnamed.clear();
      await pull(action.page);
      observe("unnamed", [...unnamed]);
      observe("mirror", await mirror());
    }
  }
};

function broken(change: () => { mockRestore: () => void }): Driver<History> {
  return async (history, observe) => {
    const spy = change();
    try {
      await driver(history, observe);
    } finally {
      spy.mockRestore();
    }
  };
}

const ORACLE: Oracle<History> = {
  name: "member task mirror",
  owns: [
    "packages/core/src/modules/team/team.service.ts",
    "packages/core/src/modules/team/domain/member-task/member-task.aggregate.ts",
    "packages/core/src/modules/team/database/member-task/member-task.repository.ts",
  ],
  laws: LAWS,
  limits: LIMITS,
  checkpoints: {
    mirror: "mirrors-the-window",
    unnamed: "names-every-task-that-changed",
    again: "a-page-applied-twice-changes-nothing",
    passed: "passes-out-of-the-window",
  },
  histories,
  constructed: {
    "a task that passes out of the window, then comes back with its documents":
      [
        { kind: "task", task: 0, change: "archive" },
        { kind: "document", document: 0, gone: false },
        { kind: "pull", page: 1 },
        { kind: "days", count: 31 },
        { kind: "document", document: 3, gone: false },
        { kind: "pull", page: 1 },
        { kind: "again" },
        { kind: "task", task: 0, change: "unarchive" },
        { kind: "pull", page: 1 },
        { kind: "again" },
      ],
    "documents pulled before their task, and a task deleted": [
      { kind: "document", document: 1, gone: false },
      { kind: "pull", page: 4 },
      { kind: "task", task: 1, change: "turn" },
      { kind: "pull", page: 4 },
      { kind: "task", task: 1, change: "delete" },
      { kind: "pull", page: 1 },
    ],
  },
  model: (history) => simulate(history).observations,
  driver,
  reach: {
    states: [
      "a task passed out of the window",
      "left a task out of the window",
      "applied a page twice",
      "pulled several pages",
      "pulled a deleted task",
      "pulled a document before its task",
    ],
    classify: (history) => simulate(history).states,
  },
  calibrations: [
    {
      name: "a task that loses the documents it receives",
      laws: ["mirrors-the-window"],
      driver: broken(() =>
        vi
          .spyOn(MemberTaskAggregate.prototype, "receive")
          .mockReturnValue(undefined),
      ),
    },
    {
      name: "a window that never ends",
      laws: ["mirrors-the-window", "passes-out-of-the-window"],
      driver: broken(() =>
        vi
          .spyOn(SyncWindowDomainService.prototype, "edge")
          .mockReturnValue(new Date(0)),
      ),
    },
  ],
};

oracleSuite(ORACLE, { runs: RUNS });

exhaustiveSuite<History, Action[], Action>(ORACLE, {
  starts: {
    "nothing shared": [],
    "a task and its document, pulled": [
      { kind: "task", task: 0, change: "rename" },
      { kind: "document", document: 0, gone: false },
      { kind: "pull", page: 4 },
    ],
  },
  actions: {
    "rename a task": { kind: "task", task: 0, change: "rename" },
    "turn a task": { kind: "task", task: 0, change: "turn" },
    "archive a task": { kind: "task", task: 0, change: "archive" },
    "restore a task": { kind: "task", task: 0, change: "unarchive" },
    "delete a task": { kind: "task", task: 0, change: "delete" },
    "archive another task": { kind: "task", task: 1, change: "archive" },
    "save a document": { kind: "document", document: 0, gone: false },
    "save another document": { kind: "document", document: 3, gone: false },
    "delete a document": { kind: "document", document: 0, gone: true },
    "a day later": { kind: "days", count: 1 },
    "16 days later": { kind: "days", count: 16 },
    "31 days later": { kind: "days", count: 31 },
    "pull row by row": { kind: "pull", page: 1 },
    "pull all at once": { kind: "pull", page: 4 },
    "apply the last page again": { kind: "again" },
  },
  history: ({ start, actions }) => [...start, ...actions],
  admissible: null,
  state: null,
});
