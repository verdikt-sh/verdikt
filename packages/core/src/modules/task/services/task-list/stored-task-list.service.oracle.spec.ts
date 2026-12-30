import { ofType } from "@nestjs/cqrs";
import { ArgumentInvalidException } from "@repo/core/libs/exceptions/exception";
import { oneSpace } from "@repo/core/libs/space/space-read";
import {
  TASK_DB,
  type TaskDb,
} from "@repo/core/modules/task/database/task.tables";
import {
  TASK_REPOSITORY,
  type TaskRepositoryPort,
} from "@repo/core/modules/task/database/task/task.repository.port";
import { PickedUpTaskChangedEvent } from "@repo/core/modules/task/domain/picked-up-task/picked-up-task-changed.event";
import type { MemberTaskState } from "@repo/core/modules/task/domain/picked-up-task/picked-up-task.aggregate";
import { TaskOrderDomainService } from "@repo/core/modules/task/domain/services/task-order/task-order.domain-service";
import { TaskStateChangedEvent } from "@repo/core/modules/task/domain/task/task-state-changed.event";
import { TaskAggregate } from "@repo/core/modules/task/domain/task/task.aggregate";
import {
  TASK_LIST,
  type TaskListPort,
} from "@repo/core/modules/task/services/task-list/task-list.port";
import {
  dispatch,
  type Driver,
  type Handlers,
  type Law,
  type Observation,
  type Oracle,
  oracleSuite,
} from "@repo/core/test-utils/oracle";
import { ranked } from "@repo/core/test-utils/oracle-exhaustive";
import { exhaustiveSuite } from "@repo/core/test-utils/oracle-exhaustive-suite";
import {
  bootTaskCreation,
  type TaskCreationBed,
} from "@repo/core/test-utils/task-creation-testing";
import * as fc from "fast-check";
import { afterAll } from "vitest";

type OnOff = "on" | "off";

type Action =
  | { kind: "rename"; task: number; title: string }
  | { kind: "retitle"; task: number; from: string; to: string }
  | { kind: "pin"; task: number }
  | { kind: "unpin"; task: number }
  | { kind: "turn"; task: number; state: OnOff }
  | { kind: "archive"; task: number; documents: number | null }
  | { kind: "restore"; task: number }
  | { kind: "move"; task: number; before: number | null }
  | { kind: "pickUp"; task: number; title: string; state: OnOff }
  | { kind: "putDown"; task: number }
  | { kind: "followMemberTask"; task: number; state: MemberTaskState }
  | { kind: "followMemberTitle"; task: number; title: string }
  | { kind: "forgetPickedUp"; organisation: number };

type Step = Action[];

interface History {
  pins: boolean[];
  steps: Step[];
}

const LAWS: Law[] = [
  {
    id: "answers-each-write",
    statement:
      "a write says what it changed, refuses a task the list does not hold, and announces each change of state and each change of a picked-up task once",
    authority:
      'task GLOSSARY "publishes `TaskStateChangedEvent`"; ADR-0184: "publishes `TaskStateChangedEvent` when the state changed"; ADR-0145: "Each new state publishes `PickedUpTaskChangedEvent`"',
  },
  {
    id: "lists-the-live-tasks-in-order",
    statement:
      "the list gives my live tasks in the manual order with each write kept, then the picked-up tasks not put down from the oldest, whatever writes ran at once",
    authority:
      'ADR-0064: "The positions form one order across both sections"; ADR-0089: "The live lists leave the archives out"; ADR-0144: "the task leaves the task list"; picked-up-task.repository.spec "lists the tasks picked up from the oldest"; ADR-0184: "run in the same per-task queue"',
  },
  {
    id: "lists-the-archives-latest-first",
    statement:
      "the archives give each archived task with its count of documents, the latest archived first, whole and apart from the list",
    authority:
      'ADR-0089: "sorted by the date of the archive, the latest first, with no pagination"',
  },
];

const LIMITS =
  "Positions follow TaskOrderDomainService, which has its own oracle. Writes run at once are answered in the order they were asked; a move runs beside a write that leaves its section and its archive alone. Relaunches, sessions, worktrees and the server are left to the unit tests.";

const OWN = 4;
const PICKED = 2;
const TITLES = ["Fix the login", "Dark mode", "  \n", "Ship the sync"];
const ORGANISATIONS = ["org-1", "org-2"];

const anyTask = fc.nat(OWN + PICKED - 1);
const ownTask = fc.nat(OWN - 1);
const pickedTask = fc.integer({ min: OWN, max: OWN + PICKED - 1 });
const title = fc.constantFrom(...TITLES);
const onOff = fc.constantFrom<OnOff>("on", "off");

const rename = fc.record({
  kind: fc.constant("rename" as const),
  task: anyTask,
  title,
});
const retitle = fc.record({
  kind: fc.constant("retitle" as const),
  task: ownTask,
  from: title,
  to: title,
});
const turn = fc.record({
  kind: fc.constant("turn" as const),
  task: anyTask,
  state: onOff,
});
const pin = fc.record({
  kind: fc.constantFrom("pin" as const, "unpin" as const),
  task: ownTask,
});
const archive = fc.record({
  kind: fc.constant("archive" as const),
  task: anyTask,
  documents: fc.option(fc.nat(3)),
});
const move = fc.record({
  kind: fc.constant("move" as const),
  task: ownTask,
  before: fc.option(ownTask, { freq: 4 }),
});
const putDown = fc.record({
  kind: fc.constant("putDown" as const),
  task: pickedTask,
});
const followMemberTask = fc.record({
  kind: fc.constant("followMemberTask" as const),
  task: pickedTask,
  state: fc.constantFrom<MemberTaskState>("on", "off", "archived", "gone"),
});
const followMemberTitle = fc.record({
  kind: fc.constant("followMemberTitle" as const),
  task: pickedTask,
  title: fc.constantFrom("Their task", "Their plan"),
});
const pickUp = fc.record({
  kind: fc.constant("pickUp" as const),
  task: pickedTask,
  title: fc.constantFrom("Their task", "Their plan"),
  state: onOff,
});
const restore = fc.record({
  kind: fc.constant("restore" as const),
  task: anyTask,
});
const forgetPickedUp = fc.record({
  kind: fc.constant("forgetPickedUp" as const),
  organisation: fc.nat(ORGANISATIONS.length - 1),
});

const alone: fc.Arbitrary<Step> = fc
  .oneof<fc.Arbitrary<Action>[]>(
    rename,
    retitle,
    turn,
    pin,
    archive,
    restore,
    move,
    putDown,
    followMemberTask,
    followMemberTitle,
    pickUp,
    forgetPickedUp,
  )
  .map((action) => [action]);
const beside: fc.Arbitrary<Action> = fc.oneof(rename, retitle, turn);
const together: fc.Arbitrary<Step> = fc.oneof(
  fc.array(
    fc.oneof<fc.Arbitrary<Action>[]>(
      rename,
      retitle,
      turn,
      pin,
      archive,
      putDown,
      followMemberTask,
      followMemberTitle,
      pickUp,
    ),
    { minLength: 2, maxLength: 3 },
  ),
  fc.tuple(move, beside),
  fc.tuple(beside, move),
);

const histories: fc.Arbitrary<History> = fc.record({
  pins: fc.array(fc.boolean(), { minLength: OWN, maxLength: OWN }),
  steps: fc.array(fc.oneof(alone, together), { maxLength: 12 }),
});

interface OwnTask {
  id: number;
  title: string;
  pinned: boolean;
  position: number;
  state: OnOff;
  archive: { at: number; documents: number | null } | null;
}

interface HeldTask {
  id: number;
  title: string;
  organisation: number;
  member: MemberTaskState;
  mine: OnOff;
  putDown: boolean;
  since: number;
}

const REFUSED = "refused";

function firstWords(words: string): string {
  return words.trim().split("\n")[0] ?? "";
}

function works({ putDown: down, member }: HeldTask): boolean {
  return !down && (member === "on" || member === "off");
}

class ModelList {
  public readonly states: string[] = [];
  readonly #order = new TaskOrderDomainService();
  readonly #own: OwnTask[];
  readonly #held = new Map<number, HeldTask>();
  #events: string[] = [];

  public constructor(pins: readonly boolean[]) {
    this.#own = pins.map((pinned, id) => ({
      id,
      title: `Task ${String(id)}`,
      pinned,
      position: id,
      state: "on",
      archive: null,
    }));
  }

  public own(id: number): OwnTask | null {
    return this.#own[id] ?? null;
  }

  public held(id: number): HeldTask | null {
    return this.#held.get(id) ?? null;
  }

  public hold(task: HeldTask): void {
    this.#held.set(task.id, task);
  }

  public forget(organisation: number): void {
    for (const task of this.#held.values()) {
      if (task.organisation === organisation) {
        this.states.push("forgot a picked-up task");
        this.#held.delete(task.id);
        if (works(task) && task.mine === "on") this.turned(task.id, "off");
        this.changed(task.id);
      }
    }
  }

  public turned(id: number, state: OnOff): void {
    this.#events.push(`${String(id)} ${state}`);
  }

  public changed(id: number): void {
    this.#events.push(`${String(id)} changed`);
  }

  public live(): OwnTask[] {
    return this.#own
      .filter((task) => task.archive === null)
      .toSorted(
        (left, right) => left.position - right.position || left.id - right.id,
      );
  }

  public place(id: number, before: number | null): boolean {
    const live = this.live();
    const task = live.find((candidate) => candidate.id === id);
    const next = live.find((candidate) => candidate.id === before);
    if (
      task === undefined ||
      (before !== null && next?.pinned !== task.pinned)
    ) {
      return false;
    }
    const positions = this.#order.positions(
      live.map((placed) => ({ ...placed, id: String(placed.id) })),
      {
        taskId: String(id),
        beforeTaskId: before === null ? null : String(before),
      },
    );
    for (const placed of live) {
      placed.position = positions.get(String(placed.id)) ?? placed.position;
    }
    return true;
  }

  public top(): number {
    return Math.min(1, ...this.live().map(({ position }) => position)) - 1;
  }

  public takeEvents(): string[] {
    const events = this.#events.toSorted();
    this.#events = [];
    return events;
  }

  public shown(): object {
    return {
      own: this.live().map((task) => ({
        id: task.id,
        title: task.title,
        pinned: task.pinned,
        state: task.state,
      })),
      pickedUp: [...this.#held.values()]
        .filter((task) => !task.putDown)
        .toSorted(
          (left, right) => left.since - right.since || left.id - right.id,
        )
        .map((task) => ({
          id: task.id,
          title: task.title,
          member: task.member,
          state: works(task) ? task.mine : "off",
        })),
    };
  }

  public rows(): object {
    return { own: this.#own, held: [...this.#held.values()] };
  }

  public archives(): object[] {
    return this.#own
      .flatMap(({ id, title: kept, archive: put }) =>
        put === null ? [] : [{ id, title: kept, ...put }],
      )
      .toSorted((left, right) => right.at - left.at || left.id - right.id);
  }
}

interface ModelSubject {
  list: ModelList;
  at: number;
}

const MODEL: Handlers<Action, ModelSubject, unknown> = {
  rename: ({ list }, action) => {
    const task = list.own(action.task);
    if (task === null) return REFUSED;
    task.title = firstWords(action.title) || task.title;
    return undefined;
  },
  retitle: ({ list }, { task: id, from, to }) => {
    const task = list.own(id);
    if (task?.title === from && firstWords(to) !== "") {
      task.title = firstWords(to);
    }
    return undefined;
  },
  pin: ({ list }, { task }) => {
    Object.assign(list.own(task) ?? {}, { pinned: true });
    return undefined;
  },
  unpin: ({ list }, { task }) => {
    Object.assign(list.own(task) ?? {}, { pinned: false });
    return undefined;
  },
  turn: ({ list }, { task: id, state }) => {
    const held = list.held(id);
    const own = list.own(id);
    if (held === null && own === null) return REFUSED;
    if (held !== null) {
      if (!works(held)) list.states.push("turn refused, put down or ended");
      if (!works(held) || held.mine === state) return false;
      held.mine = state;
    } else if (own !== null) {
      if (own.archive !== null || own.state === state) return false;
      own.state = state;
    }
    list.turned(id, state);
    return true;
  },
  archive: ({ list, at }, { task: id, documents }) => {
    const task = list.own(id);
    if (task === null) return REFUSED;
    if (task.archive !== null) return false;
    list.states.push("archived");
    if (task.state === "on") list.turned(id, "off");
    Object.assign(task, { archive: { at, documents }, state: "off" });
    return true;
  },
  restore: ({ list }, { task: id }) => {
    const task = list.own(id);
    if (task === null) return REFUSED;
    if (task.archive !== null) {
      list.states.push("restored on top");
      task.position = list.top();
      task.archive = null;
    }
    return task.state;
  },
  move: ({ list }, { task, before }) => {
    const moved = list.place(task, before);
    list.states.push(moved ? "moved" : "move refused");
    return moved ? undefined : REFUSED;
  },
  pickUp: ({ list, at }, action) => {
    const held = list.held(action.task);
    if (held !== null && !held.putDown) {
      list.states.push("pick up refused, still held");
      return REFUSED;
    }
    list.states.push(held === null ? "picked up" : "taken up again");
    list.hold({
      id: action.task,
      title: action.title,
      organisation: action.task % ORGANISATIONS.length,
      member: action.state,
      mine: "on",
      putDown: false,
      since: held?.since ?? at,
    });
    list.turned(action.task, "on");
    return "on";
  },
  putDown: ({ list }, { task: id }) => {
    const held = list.held(id);
    if (held === null || held.putDown) return false;
    if (works(held) && held.mine === "on") list.turned(id, "off");
    Object.assign(held, { putDown: true, mine: "off" });
    list.states.push("put down");
    return true;
  },
  followMemberTask: ({ list }, { task: id, state }) => {
    const held = list.held(id);
    if (held === null || held.member === state) return undefined;
    const wasOn = works(held) && held.mine === "on";
    held.member = state;
    if (state === "archived" || state === "gone") {
      held.mine = "off";
      list.states.push("ended");
      if (wasOn) list.turned(id, "off");
    }
    list.changed(id);
    return undefined;
  },
  followMemberTitle: ({ list }, action) => {
    Object.assign(list.held(action.task) ?? {}, { title: action.title });
    return undefined;
  },
  forgetPickedUp: ({ list }, { organisation }) => {
    list.forget(organisation);
    return undefined;
  },
};

interface Simulation {
  observations: Observation[];
  states: string[];
  rows: object;
}

function simulate({ pins, steps }: History): Simulation {
  const list = new ModelList(pins);
  const observations: Observation[] = [];
  for (const [at, step] of steps.entries()) {
    if (step.length > 1) list.states.push("wrote at once");
    const answers = step.map((action) =>
      dispatch(MODEL, { subject: { list, at }, action }),
    );
    observations.push(
      { checkpoint: "answers", value: { answers, events: list.takeEvents() } },
      { checkpoint: "list", value: list.shown() },
      { checkpoint: "archives", value: list.archives() },
    );
  }
  return { observations, states: list.states, rows: list.rows() };
}

const START = Date.UTC(2026, 10, 14, 10);

function idOf(index: number): string {
  return `0190a3c2-7b1e-7c00-8000-00000000000${String(index)}`;
}

function indexOf(id: string): number {
  return Number(id.at(-1));
}

interface Desk {
  bed: TaskCreationBed;
  list: TaskListPort;
  repoId: string;
}

const desk: { opened: Promise<Desk> | null } = { opened: null };

async function open(): Promise<Desk> {
  const bed = await bootTaskCreation();
  const { id: repoId } = await bed.addRepo({ root: "/code/platform" });
  const list = bed.module.get<symbol, TaskListPort>(TASK_LIST);
  const opened = { bed, list, repoId };
  for (let index = OWN; index < OWN + PICKED; index += 1) {
    await pickedUpOn(opened, {
      kind: "pickUp",
      task: index,
      title: "Their task",
      state: "on",
    });
  }
  return opened;
}

afterAll(async () => {
  await (await desk.opened)?.bed.module.close();
});

function pickedUpOn(
  { list, repoId }: Desk,
  action: Extract<Action, { kind: "pickUp" }>,
) {
  return list.pickUp({
    taskId: idOf(action.task),
    repoId,
    orgId: ORGANISATIONS[action.task % ORGANISATIONS.length] ?? "",
    memberId: "member-grace",
    memberName: "Grace",
    title: action.title,
    taskFolder: "their-task",
    memberTaskState: action.state,
    lockedCopies: () => Promise.resolve(null),
  });
}

async function seeded({ bed }: Desk, pins: readonly boolean[]): Promise<void> {
  const db = bed.module.get<symbol, TaskDb>(TASK_DB);
  await db.deleteFrom("task").execute();
  await db.deleteFrom("picked_up_task").execute();
  const at = new Date(START);
  const tasks = pins.map((pinned, index) => {
    const task = TaskAggregate.create({
      id: idOf(index),
      prompt: `Task ${String(index)}`,
      repoName: "platform",
      repoRemote: null,
      position: index,
      ownership: { orgId: "local", owner: "me" },
      at,
    });
    if (pinned) task.pin(at);
    return task;
  });
  await bed.module.get<symbol, TaskRepositoryPort>(TASK_REPOSITORY).save(tasks);
}

const REAL: Handlers<Action, Desk, Promise<unknown>> = {
  rename: ({ list }, action) =>
    list.rename({ taskId: idOf(action.task), title: action.title }),
  retitle: ({ list }, { task, from, to }) =>
    list.retitle(idOf(task), { from, to }),
  pin: ({ list }, { task }) => list.pin(idOf(task)),
  unpin: ({ list }, { task }) => list.unpin(idOf(task)),
  turn: ({ list }, { task, state }) => list.turn({ taskId: idOf(task), state }),
  archive: ({ list }, { task, documents }) =>
    list.archive(idOf(task), { documents }),
  restore: async ({ list }, { task }) => (await list.restore(idOf(task))).state,
  move: ({ list }, { task, before }) =>
    list.move({
      taskId: idOf(task),
      beforeTaskId: before === null ? null : idOf(before),
    }),
  pickUp: async (opened, action) => (await pickedUpOn(opened, action)).state,
  putDown: ({ list }, { task }) => list.putDown(idOf(task)),
  followMemberTask: ({ list }, { task, state }) =>
    list.followMemberTask(idOf(task), state),
  followMemberTitle: ({ list }, action) =>
    list.followMemberTitle(idOf(action.task), action.title),
  forgetPickedUp: ({ list }, { organisation }) =>
    list.forgetPickedUp(ORGANISATIONS[organisation] ?? ""),
};

async function answered(work: Promise<unknown>): Promise<unknown> {
  try {
    return await work;
  } catch (error) {
    if (error instanceof ArgumentInvalidException) return REFUSED;
    throw error;
  }
}

async function shownBy({ list }: Desk): Promise<object> {
  const { tasks } = await list.list();
  return {
    own: tasks
      .filter((task) => task.pickedUp === null)
      .map((task) => ({
        id: indexOf(task.id),
        title: task.title,
        pinned: task.pinned,
        state: task.state,
      })),
    pickedUp: tasks.flatMap((task) =>
      task.pickedUp === null
        ? []
        : [
            {
              id: indexOf(task.id),
              title: task.title,
              member: task.pickedUp.memberTaskState,
              state: task.state,
            },
          ],
    ),
  };
}

async function archivesOf({ list }: Desk): Promise<object[]> {
  const { tasks } = await list.archived(oneSpace(null));
  return tasks.map((task) => ({
    id: indexOf(task.id),
    title: task.title,
    at: task.archivedAt.getTime() - START,
    documents: task.documentCount,
  }));
}

type Play = (opened: Desk, step: Step) => Promise<unknown[]>;

const playAtOnce: Play = (opened, step) =>
  Promise.all(
    step.map((action) => answered(dispatch(REAL, { subject: opened, action }))),
  );

function driverWith(play: Play): Driver<History> {
  return async ({ pins, steps }, observe) => {
    desk.opened ??= open();
    const opened = await desk.opened;
    const { bed } = opened;
    await seeded(opened, pins);
    const events: string[] = [];
    const heard = [
      bed.events
        .pipe(ofType(TaskStateChangedEvent))
        .subscribe(({ taskId, state }) =>
          events.push(`${String(indexOf(taskId))} ${state}`),
        ),
      bed.events
        .pipe(ofType(PickedUpTaskChangedEvent))
        .subscribe(({ taskId }) =>
          events.push(`${String(indexOf(taskId))} changed`),
        ),
    ];
    try {
      for (const [at, step] of steps.entries()) {
        bed.clock.set(new Date(START + at));
        const answers = await play(opened, step);
        observe("answers", {
          answers,
          events: events.splice(0).toSorted(),
        });
        observe("list", await shownBy(opened));
        observe("archives", await archivesOf(opened));
      }
    } finally {
      for (const subscription of heard) subscription.unsubscribe();
    }
  };
}

const forgetsTitlesAtOnce: Play = async (opened, step) => {
  const kept = await playAtOnce(
    opened,
    step.length === 1
      ? step
      : step.filter(({ kind }) => kind !== "followMemberTitle"),
  );
  return step.map(({ kind }) =>
    kind === "followMemberTitle" ? undefined : kept.shift(),
  );
};

const losesTheCount: Play = (opened, step) =>
  playAtOnce(
    opened,
    step.map((action) =>
      action.kind === "archive" ? { ...action, documents: null } : action,
    ),
  );

const putsDownTwice: Play = async (opened, step) => {
  const answers = await playAtOnce(opened, step);
  return step.map(({ kind }, index) =>
    kind === "putDown" ? true : answers[index],
  );
};

const PINS = [true, false, false, true];

const ORACLE: Oracle<History> = {
  name: "stored task list",
  owns: [
    "packages/core/src/modules/task/services/task-list/stored-task-list.service.ts",
    "packages/core/src/modules/task/services/task-pick-up/task-pick-up.service.ts",
  ],
  laws: LAWS,
  limits: LIMITS,
  checkpoints: {
    answers: "answers-each-write",
    list: "lists-the-live-tasks-in-order",
    archives: "lists-the-archives-latest-first",
  },
  histories,
  constructed: {
    "a member renames and archives at once a task I put down, take up and lose":
      {
        pins: PINS,
        steps: [
          [{ kind: "pickUp", task: 4, title: "Their task", state: "on" }],
          [{ kind: "pickUp", task: 4, title: "Their task", state: "on" }],
          [
            { kind: "followMemberTitle", task: 4, title: "Their plan" },
            { kind: "followMemberTask", task: 4, state: "archived" },
          ],
          [{ kind: "turn", task: 4, state: "on" }],
          [{ kind: "putDown", task: 4 }],
          [{ kind: "putDown", task: 4 }],
          [{ kind: "pickUp", task: 4, title: "Their task", state: "off" }],
          [{ kind: "forgetPickedUp", organisation: 0 }],
          [{ kind: "pickUp", task: 4, title: "Their task", state: "on" }],
        ],
      },
    "a task archived, renamed, restored on top, then moved while it is renamed":
      {
        pins: PINS,
        steps: [
          [{ kind: "archive", task: 2, documents: 3 }],
          [{ kind: "archive", task: 1, documents: null }],
          [{ kind: "rename", task: 2, title: "Dark mode" }],
          [{ kind: "move", task: 2, before: 1 }],
          [{ kind: "restore", task: 2 }],
          [{ kind: "restore", task: 1 }],
          [
            { kind: "move", task: 2, before: 1 },
            { kind: "rename", task: 2, title: "Ship the sync" },
          ],
        ],
      },
  },
  model: (history) => simulate(history).observations,
  driver: driverWith(playAtOnce),
  reach: {
    states: [
      "wrote at once",
      "archived",
      "restored on top",
      "moved",
      "move refused",
      "picked up",
      "pick up refused, still held",
      "taken up again",
      "put down",
      "ended",
      "turn refused, put down or ended",
      "forgot a picked-up task",
    ],
    classify: (history) => simulate(history).states,
  },
  calibrations: [
    {
      name: "a list that loses a title written beside another change",
      laws: ["lists-the-live-tasks-in-order"],
      driver: driverWith(forgetsTitlesAtOnce),
    },
    {
      name: "an archive that loses its count of documents",
      laws: ["lists-the-archives-latest-first"],
      driver: driverWith(losesTheCount),
    },
    {
      name: "a put down that always says it did",
      laws: ["answers-each-write"],
      driver: driverWith(putsDownTwice),
    },
  ],
};

oracleSuite(ORACLE, { runs: 60 });

function isInstant(_value: number, key: string): boolean {
  return key === "at" || key === "since";
}

function lastValue(trace: readonly Observation[], checkpoint: string): unknown {
  return (
    trace.findLast((observation) => observation.checkpoint === checkpoint)
      ?.value ?? null
  );
}

exhaustiveSuite<History, boolean[], Step>(ORACLE, {
  starts: { "two pinned tasks and two others": PINS },
  actions: {
    rename: [{ kind: "rename", task: 1, title: "Dark mode" }],
    "rename to nothing": [{ kind: "rename", task: 1, title: "  \n" }],
    "rename a task it does not own": [
      { kind: "rename", task: 4, title: "Dark mode" },
    ],
    retitle: [{ kind: "retitle", task: 1, from: "Task 1", to: "The sync" }],
    pin: [{ kind: "pin", task: 1 }],
    unpin: [{ kind: "unpin", task: 0 }],
    "turn off": [{ kind: "turn", task: 1, state: "off" }],
    "turn on": [{ kind: "turn", task: 1, state: "on" }],
    "archive with 3 documents": [{ kind: "archive", task: 1, documents: 3 }],
    "archive another with no count": [
      { kind: "archive", task: 2, documents: null },
    ],
    restore: [{ kind: "restore", task: 1 }],
    "restore another": [{ kind: "restore", task: 2 }],
    "move up": [{ kind: "move", task: 2, before: 1 }],
    "move last": [{ kind: "move", task: 1, before: null }],
    "move before a pinned task": [{ kind: "move", task: 1, before: 0 }],
    "pick up a task that is on": [
      { kind: "pickUp", task: 4, title: "Their task", state: "on" },
    ],
    "pick up a task that is off": [
      { kind: "pickUp", task: 4, title: "Their plan", state: "off" },
    ],
    "pick up another": [
      { kind: "pickUp", task: 5, title: "Their task", state: "on" },
    ],
    "put down": [{ kind: "putDown", task: 4 }],
    "turn off the picked-up task": [{ kind: "turn", task: 4, state: "off" }],
    "turn on the picked-up task": [{ kind: "turn", task: 4, state: "on" }],
    "the member turns it on": [
      { kind: "followMemberTask", task: 4, state: "on" },
    ],
    "the member turns it off": [
      { kind: "followMemberTask", task: 4, state: "off" },
    ],
    "the member archives it": [
      { kind: "followMemberTask", task: 4, state: "archived" },
    ],
    "the member deletes it": [
      { kind: "followMemberTask", task: 4, state: "gone" },
    ],
    "the member renames it": [
      { kind: "followMemberTitle", task: 4, title: "Their plan" },
    ],
    "leave its organisation": [{ kind: "forgetPickedUp", organisation: 0 }],
    "rename while it archives": [
      { kind: "rename", task: 1, title: "Dark mode" },
      { kind: "archive", task: 1, documents: 3 },
    ],
    "turn off while it is renamed": [
      { kind: "turn", task: 1, state: "off" },
      { kind: "rename", task: 1, title: "Dark mode" },
    ],
    "move while it is renamed": [
      { kind: "move", task: 2, before: 1 },
      { kind: "rename", task: 2, title: "Dark mode" },
    ],
    "the member renames and archives it at once": [
      { kind: "followMemberTitle", task: 4, title: "Their plan" },
      { kind: "followMemberTask", task: 4, state: "archived" },
    ],
    "pick up and put down at once": [
      { kind: "pickUp", task: 4, title: "Their task", state: "on" },
      { kind: "putDown", task: 4 },
    ],
  },
  history: ({ start, actions }) => ({ pins: start, steps: [...actions] }),
  admissible: null,
  state: {
    model: (history) => ranked(simulate(history).rows, isInstant),
    observed: (trace) =>
      ranked(
        {
          list: lastValue(trace, "list"),
          archives: lastValue(trace, "archives"),
        },
        isInstant,
      ),
  },
});
