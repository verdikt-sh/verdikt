import {
  TaskAggregate,
  type TaskProps,
} from "@repo/core/modules/task/domain/task/task.aggregate";
import { TaskNotPersonalException } from "@repo/core/modules/task/domain/task/task.exceptions";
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
import { titleRule } from "@repo/core/test-utils/title-rule";
import * as fc from "fast-check";

type Action =
  | { kind: "onBranch"; branch: string; at: number }
  | { kind: "rename"; title: string; at: number }
  | { kind: "retitle"; from: string; to: string; at: number }
  | { kind: "moveTo"; position: number; at: number }
  | { kind: "pin"; at: number }
  | { kind: "unpin"; at: number }
  | { kind: "archive"; documents: number | null; at: number }
  | { kind: "restore"; at: number }
  | { kind: "turn"; state: "on" | "off"; at: number }
  | { kind: "moveToOrganisation"; orgId: string; at: number };

interface History {
  prompt: string;
  unknownState: boolean;
  createdAt: number;
  attached: string[];
  actions: Action[];
  deletions: number[];
}

const LAWS: Law[] = [
  {
    id: "starts-on-and-unpinned",
    statement:
      "a new task is on, live, not pinned, with no branch, titled by the first line of its prompt that is not blank, cut at 120 characters at the end of a word with an ellipsis",
    authority:
      'task GLOSSARY "Title", "State"; task.aggregate.spec "is titled by the first line of its prompt that is not blank", "is on when it is created"',
  },
  {
    id: "keeps-one-title-rule",
    statement:
      "a new title follows the rule of the first one, a blank or equal one changes nothing, and a short title replaces only the title its session had",
    authority:
      'task GLOSSARY "Title"; task.aggregate.spec "keeps its title and its date when the new title is blank or the same", "takes the short title of its session while its title is still the one the session had"',
  },
  {
    id: "places-apart-from-the-rest",
    statement:
      "a branch, a position or a pin changes itself alone, and pinning never moves the task",
    authority:
      'ADR-0064: "Pinning or unpinning changes the flag alone, never the position"; task.aggregate.spec "takes a branch once its worktree is ready, and a new place"',
  },
  {
    id: "archives-once",
    statement:
      "archiving a live task stores `archived`, its date and its count of documents, reads it off, and does nothing the second time",
    authority:
      'ADR-0089: "An archived task holds `state = \'archived\'`, plus the synced, nullable `archived_at` and `archived_documents`"; task GLOSSARY "archives a task once"',
  },
  {
    id: "restores-off",
    statement:
      "restoring an archived task sets it off, whatever it was before, clears its date and count, and does nothing on a live task",
    authority:
      'ADR-0089: "Restoring a task sets it `off` and clears both columns: the state it had before is not kept"',
  },
  {
    id: "turns-only-while-live",
    statement:
      "a turn sets the state of a live task, says whether it changed what is stored, and is refused while the task is archived",
    authority:
      'ADR-0089: "`turn` refuses an archived task"; task.aggregate.spec "replaces a state this version does not know when it is turned on, touched"',
  },
  {
    id: "moves-one-way",
    statement:
      "only a Personal task moves to an organisation, taking its organisation and owner; one of an attached organisation is refused and unchanged",
    authority:
      'ADR-0183: "A Personal task can move to an organisation, never back"; task GLOSSARY "Move to an organisation"',
  },
  {
    id: "is-deleted-once",
    statement: "the first deletion dates the task, a later one changes nothing",
    authority:
      'task.aggregate.spec "changes nothing when the branch, the place or the deletion is already so"',
  },
];

const LIMITS =
  "A task changed after its deletion is out of reach: the repository reads no deleted task. Persistence, the queues and the events are the task list's.";

const ID = "task-1";
const LOCAL = { orgId: "local", owner: "me" };
const ORGANISATIONS = ["contoso", "northwind"];
const TITLE_LENGTH = 120;
const UNKNOWN_STATE = "frozen";

const instant = fc.integer({ min: 0, max: 1_000_000 });
const text = fc.oneof(
  fc.constantFrom(
    "",
    "  \n\t",
    "Fix the login",
    "\n\n  Fix the login \nSee the logs",
    "Safari crash",
    `${"é".repeat(119)}🎉🎉`,
    `${"a".repeat(119)} b`,
  ),
  fc.string({ unit: fc.constantFrom("a", " ", "\n", "🎉"), maxLength: 130 }),
);

const action: fc.Arbitrary<Action> = fc.oneof(
  fc.record({
    kind: fc.constant("onBranch" as const),
    branch: fc.constantFrom("ada/fix", "ada/fix-2"),
    at: instant,
  }),
  fc.record({ kind: fc.constant("rename" as const), title: text, at: instant }),
  fc.record({
    kind: fc.constant("retitle" as const),
    from: text,
    to: text,
    at: instant,
  }),
  fc.record({
    kind: fc.constant("moveTo" as const),
    position: fc.integer({ min: -2, max: 2 }),
    at: instant,
  }),
  fc.record({
    kind: fc.constantFrom("pin" as const, "unpin" as const, "restore" as const),
    at: instant,
  }),
  fc.record({
    kind: fc.constant("archive" as const),
    documents: fc.option(fc.nat(3)),
    at: instant,
  }),
  fc.record({
    kind: fc.constant("turn" as const),
    state: fc.constantFrom("on" as const, "off" as const),
    at: instant,
  }),
  fc.record({
    kind: fc.constant("moveToOrganisation" as const),
    orgId: fc.constantFrom(...ORGANISATIONS),
    at: instant,
  }),
);

const histories: fc.Arbitrary<History> = fc.record({
  prompt: text,
  unknownState: fc.boolean(),
  createdAt: instant,
  attached: fc.subarray(ORGANISATIONS),
  actions: fc.array(action, { maxLength: 14 }),
  deletions: fc.array(instant, { maxLength: 2 }),
});

interface ModelTask {
  orgId: string;
  owner: string;
  title: string;
  branch: string | null;
  position: number;
  pinned: boolean;
  live: string;
  archive: { at: number; documents: number | null } | null;
  deletedAt: number | null;
  updatedAt: number;
}

interface Simulation {
  observations: Observation[];
  states: string[];
  task: ModelTask;
}

interface ModelSubject {
  task: ModelTask;
  attached: string[];
  state: (entered: string) => void;
}

function recordOf(task: ModelTask): object {
  return {
    id: ID,
    orgId: task.orgId,
    owner: task.owner,
    visibility: "organization",
    storedVisibility: "organization",
    title: task.title,
    repoName: "platform",
    repoRemote: "github.com/northwind/platform",
    branch: task.branch,
    position: task.position,
    pinned: task.pinned,
    state: task.archive !== null || task.live === "off" ? "off" : "on",
    storedState: task.archive === null ? task.live : "archived",
    archivedAt: task.archive?.at ?? null,
    archivedDocuments: task.archive?.documents ?? null,
    archived: task.archive !== null,
    deletedAt: task.deletedAt,
    updatedAt: task.updatedAt,
  };
}

function changed({ task }: ModelSubject, next: Partial<ModelTask>): boolean {
  Object.assign(task, next);
  return true;
}

const MODEL: Handlers<Action, ModelSubject, unknown> = {
  onBranch: (subject, { branch, at }) => {
    if (subject.task.branch === branch) {
      subject.state("kept its branch");
    } else {
      changed(subject, { branch, updatedAt: at });
    }
    return undefined;
  },
  rename: (subject, { title, at }) => {
    const next = titleRule(title);
    if (next === "") {
      subject.state("renamed to a blank title");
    } else if (next !== subject.task.title) {
      subject.state("renamed");
      changed(subject, { title: next, updatedAt: at });
    }
    return undefined;
  },
  retitle: (subject, { from, to, at }) => {
    const next = titleRule(to);
    const takes = from === subject.task.title && next !== "" && next !== from;
    subject.state(takes ? "took a short title" : "kept its title");
    return takes && changed(subject, { title: next, updatedAt: at });
  },
  moveTo: (subject, { position, at }) => {
    if (position !== subject.task.position) {
      changed(subject, { position, updatedAt: at });
    }
    return undefined;
  },
  pin: (subject, { at }) =>
    !subject.task.pinned && changed(subject, { pinned: true, updatedAt: at }),
  unpin: (subject, { at }) =>
    subject.task.pinned && changed(subject, { pinned: false, updatedAt: at }),
  archive: (subject, { documents, at }) => {
    if (subject.task.archive !== null) {
      subject.state("archived twice");
      return false;
    }
    subject.state("archived");
    return changed(subject, { archive: { at, documents }, updatedAt: at });
  },
  restore: (subject, { at }) => {
    if (subject.task.archive === null) return false;
    subject.state("restored");
    return changed(subject, { archive: null, live: "off", updatedAt: at });
  },
  turn: (subject, { state, at }) => {
    if (subject.task.archive !== null) {
      subject.state("turn refused while archived");
      return false;
    }
    if (subject.task.live === state) return false;
    subject.state(
      subject.task.live === UNKNOWN_STATE ? "left an unknown state" : "turned",
    );
    return changed(subject, { live: state, updatedAt: at });
  },
  moveToOrganisation: (subject, { orgId, at }) => {
    if (subject.attached.includes(subject.task.orgId)) {
      subject.state("refused a second move");
      return "refused";
    }
    subject.state("moved to an organisation");
    changed(subject, { orgId, owner: `me at ${orgId}`, updatedAt: at });
    return "moved";
  },
};

function simulate(history: History): Simulation {
  const observations: Observation[] = [];
  const states: string[] = [];
  const task: ModelTask = {
    ...LOCAL,
    title: titleRule(history.prompt),
    branch: null,
    position: 0,
    pinned: false,
    live: history.unknownState ? UNKNOWN_STATE : "on",
    archive: null,
    deletedAt: null,
    updatedAt: history.createdAt,
  };
  const subject: ModelSubject = {
    task,
    attached: history.attached,
    state: (entered) => states.push(entered),
  };
  states.push(history.unknownState ? "in an unknown state" : "created");
  observations.push({ checkpoint: "created", value: recordOf(task) });
  for (const step of history.actions) {
    const answer = dispatch(MODEL, { subject, action: step });
    observations.push({
      checkpoint: step.kind,
      value: { answer, task: recordOf(task) },
    });
  }
  for (const at of history.deletions) {
    states.push(task.deletedAt === null ? "deleted" : "deleted twice");
    if (task.deletedAt === null) {
      task.deletedAt = at;
      task.updatedAt = at;
    }
    observations.push({ checkpoint: "delete", value: recordOf(task) });
  }
  return { observations, states, task };
}

function recordOfTask(task: TaskAggregate): object {
  return {
    id: task.id,
    orgId: task.orgId,
    owner: task.owner,
    visibility: task.visibility,
    storedVisibility: task.storedVisibility,
    title: task.title,
    repoName: task.repoName,
    repoRemote: task.repoRemote,
    branch: task.branch,
    position: task.position,
    pinned: task.pinned,
    state: task.state,
    storedState: task.storedState,
    archivedAt: task.archivedAt?.getTime() ?? null,
    archivedDocuments: task.archivedDocuments,
    archived: task.isArchived(),
    deletedAt: task.deletedAt?.getTime() ?? null,
    updatedAt: task.updatedAt.getTime(),
  };
}

interface RealSubject {
  task: TaskAggregate;
  attached: ReadonlySet<string>;
}

function movedTo(
  { task, attached }: RealSubject,
  { orgId, at }: { orgId: string; at: number },
): string {
  try {
    task.moveToOrganisation({
      to: { orgId, owner: `me at ${orgId}` },
      attached,
      at: new Date(at),
    });
    return "moved";
  } catch (error) {
    if (error instanceof TaskNotPersonalException) return "refused";
    throw error;
  }
}

const REAL: Handlers<Action, RealSubject, unknown> = {
  onBranch: ({ task }, { branch, at }) => task.onBranch(branch, new Date(at)),
  rename: ({ task }, { title, at }) => task.rename(title, new Date(at)),
  retitle: ({ task }, { from, to, at }) =>
    task.retitle({ from, to }, new Date(at)),
  moveTo: ({ task }, { position, at }) => task.moveTo(position, new Date(at)),
  pin: ({ task }, { at }) => task.pin(new Date(at)),
  unpin: ({ task }, { at }) => task.unpin(new Date(at)),
  archive: ({ task }, { documents, at }) =>
    task.archive({ documents }, new Date(at)),
  restore: ({ task }, { at }) => task.restore(new Date(at)),
  turn: ({ task }, { state, at }) => task.turn(state, new Date(at)),
  moveToOrganisation: (subject, move) => movedTo(subject, move),
};

function propsOf(task: TaskAggregate, state: string): TaskProps {
  return {
    orgId: task.orgId,
    owner: task.owner,
    visibility: task.storedVisibility,
    title: task.title,
    repoName: task.repoName,
    repoRemote: task.repoRemote,
    branch: task.branch,
    position: task.position,
    deletedAt: task.deletedAt,
    state,
    pinned: task.pinned,
    archivedAt: task.archivedAt,
    archivedDocuments: task.archivedDocuments,
  };
}

function driverWith(Task: typeof TaskAggregate): Driver<History> {
  return (history, observe) => {
    const created = TaskAggregate.create({
      id: ID,
      prompt: history.prompt,
      repoName: "platform",
      repoRemote: "github.com/northwind/platform",
      position: 0,
      ownership: LOCAL,
      at: new Date(history.createdAt),
    });
    const state = history.unknownState ? UNKNOWN_STATE : created.storedState;
    const task = new Task({
      id: created.id,
      props: propsOf(created, state),
      createdAt: created.createdAt,
      updatedAt: created.updatedAt,
    });
    const subject = { task, attached: new Set(history.attached) };
    observe("created", recordOfTask(task));
    for (const step of history.actions) {
      const answer = dispatch(REAL, { subject, action: step });
      observe(step.kind, { answer, task: recordOfTask(task) });
    }
    for (const at of history.deletions) {
      task.delete(new Date(at));
      observe("delete", recordOfTask(task));
    }
  };
}

class RestoresOn extends TaskAggregate {
  public override restore(at: Date): boolean {
    return super.restore(at) && this.turn("on", at);
  }
}

class PinsToTheTop extends TaskAggregate {
  public override pin(at: Date): boolean {
    const pinned = super.pin(at);
    if (pinned) this.moveTo(this.position - 1, at);
    return pinned;
  }
}

const ORACLE: Oracle<History> = {
  name: "task",
  owns: ["packages/core/src/modules/task/domain/task/task.aggregate.ts"],
  laws: LAWS,
  limits: LIMITS,
  checkpoints: {
    created: "starts-on-and-unpinned",
    rename: "keeps-one-title-rule",
    retitle: "keeps-one-title-rule",
    onBranch: "places-apart-from-the-rest",
    moveTo: "places-apart-from-the-rest",
    pin: "places-apart-from-the-rest",
    unpin: "places-apart-from-the-rest",
    archive: "archives-once",
    restore: "restores-off",
    turn: "turns-only-while-live",
    moveToOrganisation: "moves-one-way",
    delete: "is-deleted-once",
  },
  histories,
  constructed: {
    "a pinned task archived twice, turned, restored twice, then turned on": {
      prompt: "Fix the login",
      unknownState: false,
      createdAt: 0,
      attached: [],
      actions: [
        { kind: "pin", at: 5 },
        { kind: "archive", documents: 2, at: 10 },
        { kind: "archive", documents: 3, at: 20 },
        { kind: "turn", state: "on", at: 30 },
        { kind: "restore", at: 40 },
        { kind: "restore", at: 50 },
        { kind: "turn", state: "on", at: 60 },
      ],
      deletions: [70, 80],
    },
    "a short title, then a name of the user, then a late short title": {
      prompt: "Fix the login",
      unknownState: true,
      createdAt: 0,
      attached: ["northwind"],
      actions: [
        { kind: "retitle", from: "Fix the login", to: "Login", at: 10 },
        { kind: "rename", title: "My own name", at: 20 },
        { kind: "retitle", from: "Login", to: "Late title", at: 30 },
        { kind: "turn", state: "on", at: 40 },
        { kind: "moveToOrganisation", orgId: "northwind", at: 50 },
        { kind: "moveToOrganisation", orgId: "contoso", at: 60 },
      ],
      deletions: [],
    },
  },
  model: (history) => simulate(history).observations,
  driver: driverWith(TaskAggregate),
  reach: {
    states: [
      "created",
      "in an unknown state",
      "left an unknown state",
      "kept its branch",
      "renamed",
      "renamed to a blank title",
      "took a short title",
      "kept its title",
      "turned",
      "archived",
      "archived twice",
      "turn refused while archived",
      "restored",
      "moved to an organisation",
      "refused a second move",
      "deleted",
      "deleted twice",
    ],
    classify: (history) => simulate(history).states,
  },
  calibrations: [
    {
      name: "a restore that turns the task on",
      laws: ["restores-off"],
      driver: driverWith(RestoresOn),
    },
    {
      name: "a pin that moves the task",
      laws: ["places-apart-from-the-rest"],
      driver: driverWith(PinsToTheTop),
    },
  ],
};

oracleSuite(ORACLE);

type Untimed<A> = A extends { at: number } ? Omit<A, "at"> : never;

type Asked = Untimed<Action> | { kind: "delete" };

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

exhaustiveSuite<
  History,
  Pick<History, "prompt" | "unknownState" | "attached">,
  Asked
>(ORACLE, {
  starts: {
    "a Personal task, one organisation attached": {
      prompt: "\n\n  Fix the login \nSee the logs",
      unknownState: false,
      attached: ["northwind"],
    },
    "no title, in an unknown state, no organisation attached": {
      prompt: "  \n\t",
      unknownState: true,
      attached: [],
    },
  },
  actions: {
    "take a branch": { kind: "onBranch", branch: "ada/fix" },
    "take another branch": { kind: "onBranch", branch: "ada/fix-2" },
    "rename to nothing": { kind: "rename", title: "  \n\t" },
    "rename to its first title": { kind: "rename", title: " Fix the login" },
    "rename past the limit": {
      kind: "rename",
      title: `${"é".repeat(TITLE_LENGTH - 1)}🎉🎉`,
    },
    "rename to a title cut at a space": {
      kind: "rename",
      title: `${"a".repeat(TITLE_LENGTH - 1)} b`,
    },
    "take a short title": {
      kind: "retitle",
      from: "Fix the login",
      to: "Login",
    },
    "take a short title of nothing": {
      kind: "retitle",
      from: "Fix the login",
      to: " ",
    },
    "take a short title over none": { kind: "retitle", from: "", to: "Login" },
    "move to 0": { kind: "moveTo", position: 0 },
    "move to -1": { kind: "moveTo", position: -1 },
    pin: { kind: "pin" },
    unpin: { kind: "unpin" },
    "archive with no count": { kind: "archive", documents: null },
    "archive with 0 documents": { kind: "archive", documents: 0 },
    "archive with 3 documents": { kind: "archive", documents: 3 },
    restore: { kind: "restore" },
    "turn on": { kind: "turn", state: "on" },
    "turn off": { kind: "turn", state: "off" },
    "move to the attached organisation": {
      kind: "moveToOrganisation",
      orgId: "northwind",
    },
    "move to another organisation": {
      kind: "moveToOrganisation",
      orgId: "contoso",
    },
    delete: { kind: "delete" },
  },
  history: ({ start, actions }) => ({
    ...start,
    createdAt: FIRST_INSTANT,
    actions: actions.flatMap((asked, index) =>
      asked.kind === "delete"
        ? []
        : [{ ...asked, at: FIRST_INSTANT + index + 1 }],
    ),
    deletions: actions.flatMap(({ kind }, index) =>
      kind === "delete" ? [FIRST_INSTANT + index + 1] : [],
    ),
  }),
  admissible: ({ actions }) =>
    actions.at(-1)?.kind === "delete" || actions.at(-2)?.kind !== "delete",
  state: {
    model: (history) =>
      ranked(
        { task: simulate(history).task, attached: history.attached },
        isInstant,
      ),
    observed: (trace) => ranked(lastRecord(trace), isInstant),
  },
});
