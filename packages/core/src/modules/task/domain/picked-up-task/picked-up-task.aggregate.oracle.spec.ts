import {
  type MemberTaskState,
  PickedUpTaskAggregate,
  type PickUpTaskInput,
} from "@repo/core/modules/task/domain/picked-up-task/picked-up-task.aggregate";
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
import * as fc from "fast-check";

type Action =
  | { kind: "turn"; state: "on" | "off" }
  | { kind: "followMemberTask"; state: MemberTaskState }
  | { kind: "retitle"; title: string }
  | { kind: "followFolder"; folder: string | null }
  | { kind: "putDown"; at: number }
  | {
      kind: "pickUpAgain";
      title: string;
      memberName: string;
      folder: string | null;
      state: "on" | "off";
    };

interface History {
  title: string;
  folder: string | null;
  memberTaskState: "on" | "off";
  actions: Action[];
}

const LAWS: Law[] = [
  {
    id: "is-picked-up-on",
    statement:
      "a member task is picked up on, not put down, whatever state its member gave it",
    authority: 'ADR-0184: "A picked-up task is picked up on"',
  },
  {
    id: "turns-while-held-and-not-ended",
    statement:
      "a turn changes my state alone, says whether it did, and is refused once the task is put down or ended",
    authority:
      'ADR-0184: "never changes `member_task_state`, and does not follow it"; "A put-down or ended picked-up task cannot be turned"',
  },
  {
    id: "ends-off-for-good",
    statement:
      "an archived or gone member task turns mine off, and one restored gives back its member task state, not mine",
    authority:
      'ADR-0184: "A member task restored by its member gives back its member task state, not mine: the picked-up task reads Off"',
  },
  {
    id: "follows-title-and-folder",
    statement:
      "the task takes each new title and task folder of the member task, and an unknown folder keeps the last one",
    authority:
      'ADR-0133: "when the Board brings a new title, the picked-up task takes it"; picked-up-task.aggregate.spec "follows the task folder the member\'s documents name, and says when it changed"',
  },
  {
    id: "is-put-down-once",
    statement: "putting down dates the task, stores it off, and happens once",
    authority:
      'ADR-0184: "Put down turns the task off", migration 0052 "off for those already put down or ended"; ADR-0144: "A task not picked up, or already put down, is refused"',
  },
  {
    id: "is-taken-up-again-only-once-put-down",
    statement:
      "a task put down is taken up again, on, with the title, member name, folder and state its member task has now; one still held is left as it is",
    authority:
      'ADR-0144: "it clears the mark, takes the member task\'s title, member name and task folder as they are now"; ADR-0145: "Picking the member task up again takes its state as it is now"; ADR-0184: "A later pick up of a task I put down turns it on"',
  },
];

const LIMITS =
  "A pick up starts from a member task on or off: an archived or gone one is refused before it reaches the aggregate (ADR-0133). The change date is not observed: no column keeps it.";

const AT = new Date("2026-11-14T10:00:00.000Z");

const title = fc.constantFrom("Their task", "Their plan", "Ship the sync");
const folder = fc.constantFrom(null, "ship-the-sync", "their-plan");
const turn = fc.constantFrom("on" as const, "off" as const);

const histories: fc.Arbitrary<History> = fc.record({
  title,
  folder,
  memberTaskState: turn,
  actions: fc.array(
    fc.oneof(
      fc.record({ kind: fc.constant("turn" as const), state: turn }),
      fc.record({
        kind: fc.constant("followMemberTask" as const),
        state: fc.constantFrom<MemberTaskState>(
          "on",
          "off",
          "archived",
          "gone",
        ),
      }),
      fc.record({ kind: fc.constant("retitle" as const), title }),
      fc.record({ kind: fc.constant("followFolder" as const), folder }),
      fc.record({ kind: fc.constant("putDown" as const), at: fc.nat(1000) }),
      fc.record({
        kind: fc.constant("pickUpAgain" as const),
        title,
        memberName: fc.constantFrom("Grace", "Grace H."),
        folder,
        state: turn,
      }),
    ),
    { maxLength: 14 },
  ),
});

interface ModelTask {
  title: string;
  memberName: string;
  folder: string | null;
  member: MemberTaskState;
  mine: "on" | "off";
  putDownAt: number | null;
}

interface ModelSubject {
  task: ModelTask;
  state: (entered: string) => void;
}

function endedIn(task: ModelTask): boolean {
  return ["archived", "gone"].includes(task.member);
}

function recordOf(task: ModelTask): object {
  const works = task.putDownAt === null && !endedIn(task);
  return {
    taskId: "member-task",
    orgId: "northwind",
    memberId: "grace",
    memberName: task.memberName,
    title: task.title,
    repoName: "platform",
    taskFolder: task.folder,
    memberTaskState: task.member,
    putDownAt: task.putDownAt,
    putDown: task.putDownAt !== null,
    ended: endedIn(task),
    state: works ? task.mine : "off",
    storedState: task.mine,
  };
}

const MODEL: Handlers<Action, ModelSubject, boolean> = {
  turn: ({ task, state }, action) => {
    if (task.putDownAt !== null || endedIn(task)) {
      state(endedIn(task) ? "turn refused, ended" : "turn refused, put down");
      return false;
    }
    const turns = task.mine !== action.state;
    if (turns) state(`turned ${action.state}`);
    task.mine = action.state;
    return turns;
  },
  followMemberTask: ({ task, state }, action) => {
    if (task.member === action.state) return false;
    const before = endedIn(task);
    task.member = action.state;
    if (endedIn(task)) {
      state(task.putDownAt === null ? "ended" : "ended while put down");
      task.mine = "off";
    } else if (before) {
      state("came back once ended");
    }
    return true;
  },
  retitle: ({ task }, action) => {
    const takes = task.title !== action.title;
    task.title = action.title;
    return takes;
  },
  followFolder: ({ task, state }, action) => {
    if (action.folder === null || action.folder === task.folder) return false;
    state("followed a folder");
    task.folder = action.folder;
    return true;
  },
  putDown: ({ task, state }, { at }) => {
    if (task.putDownAt !== null) {
      state("put down twice");
      return false;
    }
    state(endedIn(task) ? "put down once ended" : "put down");
    task.putDownAt = at;
    task.mine = "off";
    return true;
  },
  pickUpAgain: ({ task, state }, action) => {
    if (task.putDownAt === null) {
      state("pick up refused, still held");
      return false;
    }
    state(endedIn(task) ? "taken up again once ended" : "taken up again");
    Object.assign(task, {
      title: action.title,
      memberName: action.memberName,
      folder: action.folder ?? task.folder,
      member: action.state,
      mine: "on",
      putDownAt: null,
    } satisfies ModelTask);
    return true;
  },
};

interface Simulation {
  observations: Observation[];
  states: string[];
  task: ModelTask;
}

function simulate(history: History): Simulation {
  const states = [`picked up ${history.memberTaskState}`];
  const task: ModelTask = {
    title: history.title,
    memberName: "Grace",
    folder: history.folder,
    member: history.memberTaskState,
    mine: "on",
    putDownAt: null,
  };
  const observations: Observation[] = [
    { checkpoint: "pickedUp", value: recordOf(task) },
  ];
  const subject = { task, state: (entered: string) => states.push(entered) };
  for (const action of history.actions) {
    const answer = dispatch(MODEL, { subject, action });
    observations.push({
      checkpoint: action.kind,
      value: { answer, task: recordOf(task) },
    });
  }
  return { observations, states, task };
}

function recordOfTask(task: PickedUpTaskAggregate): object {
  return {
    taskId: task.taskId,
    orgId: task.orgId,
    memberId: task.memberId,
    memberName: task.memberName,
    title: task.title,
    repoName: task.repoName,
    taskFolder: task.taskFolder,
    memberTaskState: task.memberTaskState,
    putDownAt: task.putDownAt?.getTime() ?? null,
    putDown: task.isPutDown(),
    ended: task.hasEnded(),
    state: task.state,
    storedState: task.storedState,
  };
}

const REAL: Handlers<Action, PickedUpTaskAggregate, boolean> = {
  turn: (task, { state }) => task.turn(state, AT),
  followMemberTask: (task, { state }) => task.followMemberTask(state, AT),
  retitle: (task, action) => task.retitle(action.title),
  followFolder: (task, action) => task.followFolder(action.folder),
  putDown: (task, { at }) => task.putDown(new Date(at)),
  pickUpAgain: (task, action) =>
    task.pickUpAgain({
      title: action.title,
      memberName: action.memberName,
      taskFolder: action.folder,
      memberTaskState: action.state,
      at: AT,
    }),
};

type PickUp = (input: PickUpTaskInput) => PickedUpTaskAggregate;

function driverWith(pickUp: PickUp): Driver<History> {
  return (history, observe) => {
    const task = pickUp({
      taskId: "member-task",
      orgId: "northwind",
      memberId: "grace",
      memberName: "Grace",
      title: history.title,
      repoName: "platform",
      taskFolder: history.folder,
      memberTaskState: history.memberTaskState,
      at: AT,
    });
    observe("pickedUp", recordOfTask(task));
    for (const action of history.actions) {
      const answer = dispatch(REAL, { subject: task, action });
      observe(action.kind, { answer, task: recordOfTask(task) });
    }
  };
}

function pickUpAs(Task: typeof PickedUpTaskAggregate): PickUp {
  return ({ taskId, at, ...props }) =>
    new Task({
      id: taskId,
      props: { ...props, putDownAt: null, state: "on" },
      createdAt: at,
      updatedAt: at,
    });
}

class ComesBackOn extends PickedUpTaskAggregate {
  public override followMemberTask(state: MemberTaskState, at: Date): boolean {
    const mine = this.props.state;
    const followed = super.followMemberTask(state, at);
    this.props.state = mine;
    return followed;
  }
}

class ForgetsItsFolder extends PickedUpTaskAggregate {
  public override pickUpAgain(
    input: Parameters<PickedUpTaskAggregate["pickUpAgain"]>[0],
  ): boolean {
    const taken = super.pickUpAgain(input);
    if (taken) this.props.taskFolder = input.taskFolder;
    return taken;
  }
}

const ORACLE: Oracle<History> = {
  name: "picked-up task",
  owns: [
    "packages/core/src/modules/task/domain/picked-up-task/picked-up-task.aggregate.ts",
  ],
  laws: LAWS,
  limits: LIMITS,
  checkpoints: {
    pickedUp: "is-picked-up-on",
    turn: "turns-while-held-and-not-ended",
    followMemberTask: "ends-off-for-good",
    retitle: "follows-title-and-folder",
    followFolder: "follows-title-and-folder",
    putDown: "is-put-down-once",
    pickUpAgain: "is-taken-up-again-only-once-put-down",
  },
  histories,
  constructed: {
    "archived while put down, restored, then taken up again": {
      title: "Their task",
      folder: "their-plan",
      memberTaskState: "off",
      actions: [
        { kind: "putDown", at: 10 },
        { kind: "putDown", at: 20 },
        { kind: "followMemberTask", state: "archived" },
        { kind: "followMemberTask", state: "on" },
        { kind: "turn", state: "on" },
        {
          kind: "pickUpAgain",
          title: "Their plan",
          memberName: "Grace H.",
          folder: null,
          state: "on",
        },
        { kind: "turn", state: "off" },
      ],
    },
    "gone, turned, restored, then turned on": {
      title: "Their task",
      folder: null,
      memberTaskState: "on",
      actions: [
        { kind: "followMemberTask", state: "gone" },
        { kind: "turn", state: "on" },
        { kind: "followMemberTask", state: "on" },
        { kind: "turn", state: "on" },
      ],
    },
  },
  model: (history) => simulate(history).observations,
  driver: driverWith((input) => PickedUpTaskAggregate.pickUp(input)),
  reach: {
    states: [
      "picked up on",
      "picked up off",
      "turned on",
      "turned off",
      "turn refused, ended",
      "turn refused, put down",
      "ended",
      "ended while put down",
      "came back once ended",
      "followed a folder",
      "put down",
      "put down once ended",
      "put down twice",
      "taken up again",
      "taken up again once ended",
      "pick up refused, still held",
    ],
    classify: (history) => simulate(history).states,
  },
  calibrations: [
    {
      name: "a task that comes back in the state it had",
      laws: ["ends-off-for-good"],
      driver: driverWith(pickUpAs(ComesBackOn)),
    },
    {
      name: "a pick up that forgets the folder it cannot read",
      laws: ["is-taken-up-again-only-once-put-down"],
      driver: driverWith(pickUpAs(ForgetsItsFolder)),
    },
  ],
};

oracleSuite(ORACLE);

type Untimed<A> = A extends { at: number } ? Omit<A, "at"> : A;

const FIRST_INSTANT = 1_000_000;

function isInstant(value: number): boolean {
  return value >= FIRST_INSTANT;
}

function lastRecord(trace: readonly Observation[]): unknown {
  const value = trace.at(-1)?.value;
  return typeof value === "object" && value !== null && "task" in value
    ? value.task
    : value;
}

exhaustiveSuite<History, Omit<History, "actions">, Untimed<Action>>(ORACLE, {
  starts: {
    "a member task on, with its folder": {
      title: "Their task",
      folder: "ship-the-sync",
      memberTaskState: "on",
    },
    "a member task off, whose folder is unknown": {
      title: "Their task",
      folder: null,
      memberTaskState: "off",
    },
  },
  actions: {
    "turn on": { kind: "turn", state: "on" },
    "turn off": { kind: "turn", state: "off" },
    "the member turns it on": { kind: "followMemberTask", state: "on" },
    "the member turns it off": { kind: "followMemberTask", state: "off" },
    "the member archives it": { kind: "followMemberTask", state: "archived" },
    "the member deletes it": { kind: "followMemberTask", state: "gone" },
    "take its title": { kind: "retitle", title: "Their task" },
    "take a new title": { kind: "retitle", title: "Their plan" },
    "follow no folder": { kind: "followFolder", folder: null },
    "follow its folder": { kind: "followFolder", folder: "ship-the-sync" },
    "follow another folder": { kind: "followFolder", folder: "their-plan" },
    "put down": { kind: "putDown" },
    "pick up again on, folder unknown": {
      kind: "pickUpAgain",
      title: "Their task",
      memberName: "Grace",
      folder: null,
      state: "on",
    },
    "pick up again off, all changed": {
      kind: "pickUpAgain",
      title: "Their plan",
      memberName: "Grace H.",
      folder: "their-plan",
      state: "off",
    },
  },
  history: ({ start, actions }) => ({
    ...start,
    actions: actions.map((untimed, index) => ({
      ...untimed,
      at: FIRST_INSTANT + index,
    })),
  }),
  admissible: null,
  state: {
    model: (history) => ranked(simulate(history).task, isInstant),
    observed: (trace) => ranked(lastRecord(trace), isInstant),
  },
});
