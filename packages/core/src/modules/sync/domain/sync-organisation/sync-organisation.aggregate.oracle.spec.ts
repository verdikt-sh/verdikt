import { SyncOrganisationAggregate } from "@repo/core/modules/sync/domain/sync-organisation/sync-organisation.aggregate";
import type {
  SyncPageUploaded,
  SyncResendHistory,
  SyncResendState,
  SyncSeenEpoch,
  SyncStage,
  SyncUnansweredNumber,
  SyncUploadPhase,
  SyncUploadTotals,
} from "@repo/core/modules/sync/domain/sync-organisation/sync-organisation.types";
import {
  type Driver,
  type Law,
  type Observation,
  type Oracle,
  oracleSuite,
} from "@repo/core/test-utils/oracle";
import { ranked } from "@repo/core/test-utils/oracle-exhaustive";
import { exhaustiveSuite } from "@repo/core/test-utils/oracle-exhaustive-suite";
import * as fc from "fast-check";

type Untimed<A> = A extends { at: number } ? Omit<A, "at"> : never;

type WalkAction =
  | { kind: "restamped"; totals: SyncUploadTotals; at: number }
  | {
      kind: "page";
      phase: SyncUploadPhase;
      row: string | null;
      sent: SyncUploadTotals;
      at: number;
    }
  | { kind: "finish"; at: number }
  | { kind: "push"; applied: boolean; at: number }
  | { kind: "pull"; cursor: number; at: number }
  | { kind: "replay"; at: number }
  | { kind: "detach"; at: number }
  | { kind: "reattach"; at: number }
  | { kind: "leave"; at: number };

interface WalkHistory {
  at: number;
  actions: WalkAction[];
}

const OWNER = "packages/core/src/modules/sync/domain/sync-organisation";
const OWNS = [`${OWNER}/sync-organisation.aggregate.ts`];
const IDENTITY = { orgId: "org-1", owner: "member-1" };
const CLIENT = "client-1";
const LATEST = 2_000_000;
const MAX_ACTIONS = 14;
const PHASES: readonly SyncUploadPhase[] = ["tasks", "threads", "markdown"];

const WALK_LAWS: Law[] = [
  {
    id: "attaches-from-nothing",
    statement:
      "a new sync organisation is attached under its client for its organisation and member, restamping, with nothing sent, pulled or synced, and a first upload that starts at the tasks from nothing",
    authority:
      'ADR-0096: the row "keeps the client id, the counter and the cursor"; sync GLOSSARY "Sync organisation" and "First upload"; sync-organisation.aggregate.spec "attaches to restamp first, with nothing sent or pulled yet"',
  },
  {
    id: "counts-once-before-it-sends",
    statement:
      "once restamped, an upload that sent nothing counts what it will send, one under way keeps its counts, and the organisation uploads; restamping twice changes nothing",
    authority:
      'ADR-0099: "The count of tasks to send is taken anew once restamped"; sync-organisation.aggregate.spec "moves on to uploading once restamped, and only from restamping" and "resumes an upload it had not finished [...] without counting anew"',
  },
  {
    id: "keeps-the-page-it-reached",
    statement:
      "a page answered keeps its position, adds what it sent to the tasks and to the documents, and marks no sync by itself",
    authority:
      'ADR-0097: "The position of the last page the server answered is saved in the `sync_organisation` row, so a quit or a failure resumes there" and "`lastSyncedAt` moves only when the server applied at least one mutation of the batch"',
  },
  {
    id: "goes-live-once-uploaded",
    statement:
      "a finished upload makes the organisation live, synced then, with no position left",
    authority:
      'sync-organisation.aggregate.spec "goes live once the upload is finished, with no position left"; ADR-0097: "Only then does the engine drain the outboxes"',
  },
  {
    id: "synced-only-when-applied",
    statement:
      "a push answered moves the date of the last sync only when the server applied a mutation, a pull moves the cursor and that date, and a replay takes the cursor back to 0 and leaves that date",
    authority:
      'ADR-0097: "`lastSyncedAt` moves only when the server applied at least one mutation of the batch"; ADR-0104: "sets its cursor back to 0 and pulls once more from the start"; sync-organisation.aggregate.spec "moves the cursor back to 0 to replay the pull, and keeps when it last synced"',
  },
  {
    id: "detaches-once",
    statement:
      "a detachment keeps the client, the cursor and the upload with the date of the first call, and a second one changes nothing",
    authority:
      'ADR-0096: "Disconnect closes both outboxes, keeps their entries and the row, and the next connection to the same organisation takes the row back with the same client"; sync-organisation.aggregate.spec "detaches once, remembering when"',
  },
  {
    id: "walks-again-after-a-detach",
    statement:
      "back after a detachment, the upload starts over at the tasks from where the unfinished one began, else from the detachment; attached again without having left, it stays where it was",
    authority:
      'ADR-0099: "the first upload starts again at the tasks, from the earlier of two bounds: where the unfinished upload began, or `detached_at` when the last upload had finished [...] A quit or a failure while attached still resumes at the saved position"',
  },
  {
    id: "sends-deletions-until-one-upload-finished",
    statement:
      "an upload reads every row not deleted the first time, then what changed since its bound, or everything with its deletions when it left before one upload finished",
    authority:
      'sync GLOSSARY "First upload": "every one not deleted the first time, then those changed since it last detached, that instant included, or all of them, deletions included, while no first upload has finished"',
  },
  {
    id: "leaves-for-good",
    statement:
      "a leave detaches the organisation and keeps the date the first leave started",
    authority:
      'ADR-0183: "It marks every `sync_organisation` row of the organisation as leaving, with `leaving_at`, and detaches it"; sync-organisation.aggregate.spec "detaches when it starts leaving, and keeps when the leave started"',
  },
];

interface Walk {
  since: number | null;
  phase: SyncUploadPhase;
  after: { updatedAt: number; id: string } | null;
  tasks: { sent: number; total: number };
  documents: { sent: number; total: number };
}

interface Attachment {
  attached: boolean;
  stage: SyncStage;
  walk: Walk | null;
  counted: boolean;
  lastMutationId: number;
  cursor: number;
  seen: SyncSeenEpoch | null;
  resend: SyncResendState | null;
  resends: SyncResendHistory;
  lastSyncedAt: number | null;
  detachedAt: number | null;
  leavingAt: number | null;
  updatedAt: number;
}

function walkFrom(since: number | null): Walk {
  return {
    since,
    phase: "tasks",
    after: null,
    tasks: { sent: 0, total: 0 },
    documents: { sent: 0, total: 0 },
  };
}

function attachedAt(at: number): Attachment {
  return {
    attached: true,
    stage: "restamping",
    walk: walkFrom(null),
    counted: false,
    lastMutationId: 0,
    cursor: 0,
    seen: null,
    resend: null,
    resends: { inARow: 0, startedAt: null, owedAt: null, endedAt: null },
    lastSyncedAt: null,
    detachedAt: null,
    leavingAt: null,
    updatedAt: at,
  };
}

function isPossible(state: Attachment, action: WalkAction): boolean {
  const { kind } = action;
  if (state.leavingAt !== null) return kind === "leave";
  switch (kind) {
    case "restamped":
      return state.attached;
    case "page":
      return (
        state.attached &&
        state.stage === "uploading" &&
        PHASES.indexOf(action.phase) >=
          PHASES.indexOf(state.walk?.phase ?? "tasks")
      );
    case "finish":
      return state.attached && state.stage === "uploading";
    case "push":
    case "pull":
    case "replay":
      return state.attached && state.stage === "live";
    case "reattach":
      return !state.attached || state.stage !== "live";
    case "detach":
    case "leave":
      break;
  }
  return true;
}

function readFrom({ walk, detachedAt }: Attachment): number | null {
  if (walk === null) return null;
  if (walk.since !== null) return walk.since;
  return detachedAt === null ? null : 0;
}

function recordOf(state: Attachment): object {
  return {
    client: CLIENT,
    ...IDENTITY,
    isFor: { itself: true, otherMember: false, otherOrganisation: false },
    attached: state.attached,
    stage: state.stage,
    upload: structuredClone(state.walk),
    lastMutationId: state.lastMutationId,
    cursor: state.cursor,
    lastSyncedAt: state.lastSyncedAt,
    detachedAt: state.detachedAt,
    leavingAt: state.leavingAt,
  };
}

function restamped(
  state: Attachment,
  { totals, at }: Extract<WalkAction, { kind: "restamped" }>,
): string {
  if (state.stage !== "restamping") return "restamped twice";
  state.stage = "uploading";
  state.updatedAt = at;
  if (state.walk === null || state.counted) return "resumed its counts";
  state.walk.tasks.total = totals.tasks;
  state.walk.documents.total = totals.documents;
  return "counted what it sends";
}

function reattached(state: Attachment, at: number): string {
  const { walk, attached, detachedAt } = state;
  state.attached = true;
  state.stage = "restamping";
  state.updatedAt = at;
  if (attached) return "attached again without having left";
  state.walk = walkFrom(walk === null ? detachedAt : walk.since);
  state.counted = false;
  if (walk === null) return "came back after an upload finished";
  return walk.since === null
    ? "came back before a first upload finished"
    : "came back before a later upload finished";
}

function detached(state: Attachment, at: number): string {
  if (!state.attached) return "detached twice";
  state.attached = false;
  state.detachedAt = at;
  state.updatedAt = at;
  return "detached";
}

function step(state: Attachment, action: WalkAction): string {
  const { at } = action;
  switch (action.kind) {
    case "restamped":
      return restamped(state, action);
    case "page": {
      const { walk } = state;
      if (walk === null) return "no upload";
      walk.phase = action.phase;
      if (action.row !== null) walk.after = { updatedAt: at, id: action.row };
      walk.tasks.sent += action.sent.tasks;
      walk.documents.sent += action.sent.documents;
      state.counted ||=
        action.phase !== "tasks" ||
        action.row !== null ||
        action.sent.tasks + action.sent.documents > 0;
      state.lastMutationId += 1;
      break;
    }
    case "finish":
      state.stage = "live";
      state.walk = null;
      state.lastSyncedAt = at;
      break;
    case "push":
      state.lastMutationId += 1;
      if (action.applied) state.lastSyncedAt = at;
      break;
    case "pull":
      state.cursor = action.cursor;
      state.lastSyncedAt = at;
      break;
    case "replay":
      state.cursor = 0;
      break;
    case "reattach":
      return reattached(state, at);
    case "detach":
      return detached(state, at);
    case "leave": {
      const wasLeaving = state.leavingAt !== null;
      detached(state, at);
      state.leavingAt ??= at;
      return wasLeaving ? "left twice" : "left";
    }
  }
  state.updatedAt = at;
  return action.kind;
}

function possible(actions: readonly WalkAction[]): WalkAction[] {
  const state = attachedAt(0);
  return actions.filter((action) => {
    const isKept = isPossible(state, action);
    if (isKept) step(state, action);
    return isKept;
  });
}

interface Simulation {
  observations: Observation[];
  states: string[];
  final: Attachment;
}

function simulate({ at, actions }: WalkHistory): Simulation {
  const state = attachedAt(at);
  const observations: Observation[] = [
    { checkpoint: "attached", value: recordOf(state) },
    { checkpoint: "read-from", value: readFrom(state) },
  ];
  const states = actions.map((action) => {
    const entered = step(state, action);
    observations.push(
      {
        checkpoint: action.kind,
        value: recordOf(state),
      },
      { checkpoint: "read-from", value: readFrom(state) },
    );
    if (action.kind !== "leave") {
      observations.push({ checkpoint: "dated", value: state.updatedAt });
    }
    return entered;
  });
  return { observations, states, final: state };
}

function timeOf(date: Date | null): number | null {
  return date?.getTime() ?? null;
}

function recordOfRow(row: SyncOrganisationAggregate): object {
  const { upload } = row;
  return {
    client: row.clientId,
    orgId: row.orgId,
    owner: row.owner,
    isFor: {
      itself: row.isFor(IDENTITY),
      otherMember: row.isFor({ ...IDENTITY, owner: "member-2" }),
      otherOrganisation: row.isFor({ ...IDENTITY, orgId: "org-2" }),
    },
    attached: row.attached,
    stage: row.stage,
    upload:
      upload === null
        ? null
        : {
            since: timeOf(upload.since),
            phase: upload.phase,
            after:
              upload.after === null
                ? null
                : {
                    updatedAt: upload.after.updatedAt.getTime(),
                    id: upload.after.id,
                  },
            tasks: upload.tasks,
            documents: upload.documents,
          },
    lastMutationId: row.lastMutationId,
    cursor: row.cursor,
    lastSyncedAt: timeOf(row.lastSyncedAt),
    detachedAt: timeOf(row.detachedAt),
    leavingAt: timeOf(row.leavingAt),
  };
}

function play(row: SyncOrganisationAggregate, action: WalkAction): void {
  const at = new Date(action.at);
  switch (action.kind) {
    case "restamped":
      row.restamped(at, action.totals);
      return;
    case "page":
      row.pageUploaded({
        position: {
          phase: action.phase,
          after:
            action.row === null
              ? (row.upload?.after ?? null)
              : { updatedAt: at, id: action.row },
        },
        lastMutationId: row.lastMutationId + 1,
        sent: action.sent,
        at,
      });
      return;
    case "finish":
      row.uploadFinished(at);
      return;
    case "push":
      row.pushed(row.lastMutationId + 1, at);
      if (action.applied) row.synced(at);
      return;
    case "pull":
      row.pulled(action.cursor, at);
      return;
    case "replay":
      row.replay(at);
      return;
    case "reattach":
      row.reattach(at);
      return;
    case "detach":
      row.detach(at);
      return;
    case "leave":
      row.leave(at);
      return;
  }
}

type Attach = (at: Date) => SyncOrganisationAggregate;

function walkDriver(attach: Attach): Driver<WalkHistory> {
  return ({ at, actions }, observe) => {
    const row = attach(new Date(at));
    const observeReading = (): void => {
      observe(
        "read-from",
        row.upload === null ? null : timeOf(row.uploadSince),
      );
    };
    observe("attached", recordOfRow(row));
    observeReading();
    for (const action of actions) {
      play(row, action);
      observe(action.kind, recordOfRow(row));
      observeReading();
      if (action.kind !== "leave") observe("dated", row.updatedAt.getTime());
    }
  };
}

class ResumesAfterADetach extends SyncOrganisationAggregate {
  public override reattach(at: Date): void {
    const { upload, attached } = this.props;
    super.reattach(at);
    if (!attached && upload !== null) this.props.upload = upload;
  }
}

class StartsAtTheLastDetach extends SyncOrganisationAggregate {
  public override reattach(at: Date): void {
    const { attached, detachedAt } = this.props;
    super.reattach(at);
    if (!attached && this.props.upload !== null) {
      this.props.upload = { ...this.props.upload, since: detachedAt };
    }
  }
}

class SyncsOnEachPage extends SyncOrganisationAggregate {
  public override pageUploaded(page: SyncPageUploaded): void {
    super.pageUploaded(page);
    this.synced(page.at);
  }
}

class ForgetsWhenItLeft extends SyncOrganisationAggregate {
  public override leave(at: Date): void {
    super.leave(at);
    this.props.leavingAt = at;
  }
}

function attachAs(
  Row:
    | typeof ResumesAfterADetach
    | typeof StartsAtTheLastDetach
    | typeof SyncsOnEachPage
    | typeof ForgetsWhenItLeft,
): Attach {
  return (at) =>
    new Row({
      id: CLIENT,
      props: {
        ...IDENTITY,
        attached: true,
        stage: "restamping",
        upload: walkFromDates(),
        lastMutationId: 0,
        unanswered: [],
        provenFrom: null,
        cursor: 0,
        seen: null,
        resend: null,
        resends: { inARow: 0, startedAt: null, owedAt: null, endedAt: null },
        lastSyncedAt: null,
        detachedAt: null,
        leavingAt: null,
      },
      createdAt: at,
      updatedAt: at,
    });
}

function walkFromDates(): NonNullable<SyncOrganisationAggregate["upload"]> {
  return { ...walkFrom(null), since: null, after: null };
}

const PAGES: Record<string, Untimed<WalkAction>> = {
  "a page of tasks": {
    kind: "page",
    phase: "tasks",
    row: "task-9",
    sent: { tasks: 2, documents: 0 },
  },
  "a page of threads": {
    kind: "page",
    phase: "threads",
    row: "thread-1",
    sent: { tasks: 0, documents: 0 },
  },
  "a page of documents": {
    kind: "page",
    phase: "markdown",
    row: "document-1",
    sent: { tasks: 0, documents: 3 },
  },
  "a page of tasks that sent none": {
    kind: "page",
    phase: "tasks",
    row: "task-9",
    sent: { tasks: 0, documents: 0 },
  },
  "a step to the threads that sent nothing": {
    kind: "page",
    phase: "threads",
    row: null,
    sent: { tasks: 0, documents: 0 },
  },
  "a page that passed no row": {
    kind: "page",
    phase: "tasks",
    row: null,
    sent: { tasks: 0, documents: 0 },
  },
};

const WALK_ACTIONS: Record<string, Untimed<WalkAction>> = {
  "restamped with work": {
    kind: "restamped",
    totals: { tasks: 5, documents: 7 },
  },
  "restamped with nothing": {
    kind: "restamped",
    totals: { tasks: 0, documents: 0 },
  },
  ...PAGES,
  "the upload finishes": { kind: "finish" },
  "a push applied": { kind: "push", applied: true },
  "a push refused": { kind: "push", applied: false },
  "a pull to 42": { kind: "pull", cursor: 42 },
  "a replay": { kind: "replay" },
  "a detachment": { kind: "detach" },
  "an attachment again": { kind: "reattach" },
  "a leave": { kind: "leave" },
};

function timed(
  actions: readonly Untimed<WalkAction>[],
  from: number,
): WalkAction[] {
  return actions.map((action, index) => ({ ...action, at: from + index }));
}

const walkHistories: fc.Arbitrary<WalkHistory> = fc.record({
  at: fc.integer({ min: 1, max: LATEST }),
  actions: fc
    .array(
      fc.record({
        action: fc.constantFrom(...Object.values(WALK_ACTIONS)),
        at: fc.integer({ min: 1, max: LATEST }),
      }),
      { maxLength: MAX_ACTIONS },
    )
    .map((drawn) =>
      possible(drawn.map(({ action, at }) => ({ ...action, at }))),
    ),
});

function historyOf(names: readonly string[]): WalkHistory {
  return {
    at: 1,
    actions: timed(
      names.flatMap((name) => WALK_ACTIONS[name] ?? []),
      2,
    ),
  };
}

const WALK_ORACLE: Oracle<WalkHistory> = {
  name: "sync organisation upload",
  owns: OWNS,
  laws: WALK_LAWS,
  limits:
    "Histories follow the engine: phases only go forward, pages and the end of an upload come while it uploads, pushes and pulls once it is live, a live organisation is not attached again without a detachment, and a leaving one is never attached again (ADR-0183), which the repository holds. The date a leave gives a row already detached is settled nowhere, so it is not read.",
  checkpoints: {
    attached: "attaches-from-nothing",
    restamped: "counts-once-before-it-sends",
    page: "keeps-the-page-it-reached",
    finish: "goes-live-once-uploaded",
    push: "synced-only-when-applied",
    pull: "synced-only-when-applied",
    replay: "synced-only-when-applied",
    detach: "detaches-once",
    reattach: "walks-again-after-a-detach",
    "read-from": "sends-deletions-until-one-upload-finished",
    leave: "leaves-for-good",
    dated: "detaches-once",
  },
  histories: walkHistories,
  constructed: {
    "a disconnect in the middle of a first upload, then back (ADR-0099)":
      historyOf([
        "restamped with work",
        "a page of tasks",
        "a page of threads",
        "a detachment",
        "a detachment",
        "an attachment again",
        "restamped with work",
        "a page of tasks",
      ]),
    "a second disconnect in the middle of a later upload keeps its first bound":
      historyOf([
        "restamped with work",
        "the upload finishes",
        "a push applied",
        "a pull to 42",
        "a detachment",
        "an attachment again",
        "restamped with work",
        "a page of documents",
        "a detachment",
        "an attachment again",
      ]),
    "a quit in the middle of an upload resumes it": historyOf([
      "restamped with work",
      "a page of tasks",
      "an attachment again",
      "restamped with nothing",
      "restamped with work",
    ]),
    "a quit after a page of tasks that sent none keeps its counts": historyOf([
      "restamped with work",
      "a page of tasks that sent none",
      "an attachment again",
      "restamped with nothing",
    ]),
    "a quit after a step to the threads that sent nothing keeps its counts":
      historyOf([
        "restamped with work",
        "a step to the threads that sent nothing",
        "an attachment again",
        "restamped with nothing",
      ]),
    "a leave asked twice": historyOf([
      "restamped with work",
      "the upload finishes",
      "a push refused",
      "a pull to 42",
      "a replay",
      "a leave",
      "a leave",
    ]),
  },
  model: (history) => simulate(history).observations,
  driver: walkDriver((at) =>
    SyncOrganisationAggregate.attach({ ...IDENTITY, clientId: CLIENT, at }),
  ),
  reach: {
    states: [
      "counted what it sends",
      "resumed its counts",
      "restamped twice",
      "page",
      "finish",
      "push",
      "pull",
      "replay",
      "detached",
      "detached twice",
      "attached again without having left",
      "came back after an upload finished",
      "came back before a first upload finished",
      "came back before a later upload finished",
      "left",
      "left twice",
    ],
    classify: (history) => simulate(history).states,
  },
  calibrations: [
    {
      name: "an upload resumed at its position after a disconnect, the loss ADR-0099 fixed",
      laws: ["walks-again-after-a-detach"],
      driver: walkDriver(attachAs(ResumesAfterADetach)),
    },
    {
      name: "an unfinished upload started again from the last disconnect",
      laws: ["walks-again-after-a-detach"],
      driver: walkDriver(attachAs(StartsAtTheLastDetach)),
    },
    {
      name: "a page that marks a sync",
      laws: ["keeps-the-page-it-reached"],
      driver: walkDriver(attachAs(SyncsOnEachPage)),
    },
    {
      name: "a second leave that moves its date",
      laws: ["leaves-for-good"],
      driver: walkDriver(attachAs(ForgetsWhenItLeft)),
    },
  ],
};

oracleSuite(WALK_ORACLE);

const FIRST_INSTANT = 1_000_000;

function lastRecord(trace: readonly Observation[]): unknown {
  return trace.findLast(
    ({ checkpoint }) => checkpoint !== "read-from" && checkpoint !== "dated",
  )?.value;
}

function isInstant(value: number): boolean {
  return value >= FIRST_INSTANT;
}

const MOST_PAGES = 2;

exhaustiveSuite<WalkHistory, number, Untimed<WalkAction>>(WALK_ORACLE, {
  starts: { "a first attachment": FIRST_INSTANT },
  actions: WALK_ACTIONS,
  history: ({ start, actions }) => ({
    at: start,
    actions: timed(actions, start + 1),
  }),
  admissible: ({ actions }) => {
    const all = timed(actions, 1);
    const last = actions.at(-1);
    return (
      possible(all).length === all.length &&
      (last === undefined ||
        !["page", "push"].includes(last.kind) ||
        actions.filter(({ kind }) => kind === last.kind).length <= MOST_PAGES)
    );
  },
  state: {
    model: (history) => ranked(simulate(history).final, isInstant),
    observed: (trace) => ranked(lastRecord(trace), isInstant),
  },
});

type NumberAction =
  | { kind: "send"; writes: readonly string[] }
  | { kind: "answer"; reached: number };

interface NumberHistory {
  row: "new" | "from an older version";
  actions: NumberAction[];
}

const WRITES = ["a", "b"];
const FIRST_NUMBERS = [1, 2, 3];

const NUMBER_LAWS: Law[] = [
  {
    id: "keeps-what-each-number-carries",
    statement:
      "sending keeps, for each number not answered yet, the write it carries, or none once it carried two, and says whether that changed what is kept",
    authority:
      'sync GLOSSARY "Unanswered number": "kept with a digest of that Mutation, or with none once it carried several"; sync-organisation.aggregate.spec "trusts a number that only ever carried the same write" and "goes on doubting a number that carried two writes, whichever it carries again"',
  },
  {
    id: "forgets-only-what-the-server-reached",
    statement:
      "an answer sets the last mutation to the number the server reached, forgets the numbers up to it and keeps the others",
    authority:
      'ADR-0097: "Out of order: the engine takes the server\'s `lastMutationId`"; sync GLOSSARY "Unanswered number": "has not yet heard the server reach"; sync-organisation.aggregate.spec "forgets only the numbers the server reached, since an older push may still give out the others"',
  },
  {
    id: "doubts-a-number-of-two-writes",
    statement:
      "a write is doubted under a number that carried another one or was never kept, and every write of a row an older version wrote is, until the server answers once",
    authority:
      'sync GLOSSARY: "a lost answer, a restart or a push still being applied after this device gave up on it never makes one write pass for another"; sync-organisation.aggregate.spec "doubts every number of a row an older version wrote, until the server answers once"',
  },
];

interface Numbers {
  last: number;
  carried: Map<number, Set<string>> | null;
}

function numbersOf({ row }: NumberHistory): Numbers {
  return { last: 0, carried: row === "new" ? new Map() : null };
}

function keptOf({ carried }: Numbers): SyncUnansweredNumber[] | null {
  return carried === null
    ? null
    : [...carried].map(([id, writes]) => {
        const [only = null] = writes;
        return { id, write: writes.size === 1 ? only : null };
      });
}

function doubtsOf({ carried }: Numbers): object[] {
  return FIRST_NUMBERS.flatMap((id) =>
    WRITES.map((write) => {
      const writes = carried?.get(id);
      return {
        id,
        write,
        doubted: !(writes?.size === 1 && writes.has(write)),
      };
    }),
  );
}

function stepNumbers(numbers: Numbers, action: NumberAction): Observation {
  if (action.kind === "answer") {
    numbers.last = action.reached;
    numbers.carried = new Map(
      [...(numbers.carried ?? [])].filter(([id]) => id > action.reached),
    );
    return {
      checkpoint: "answered",
      value: { last: numbers.last, unanswered: keptOf(numbers) },
    };
  }
  const before = JSON.stringify(keptOf(numbers));
  for (const [index, write] of action.writes.entries()) {
    const id = numbers.last + 1 + index;
    const writes = numbers.carried?.get(id) ?? new Set<string>();
    numbers.carried?.set(id, writes.add(write));
  }
  return {
    checkpoint: "sent",
    value: {
      changed: JSON.stringify(keptOf(numbers)) !== before,
      unanswered: keptOf(numbers),
    },
  };
}

interface NumberSimulation {
  observations: Observation[];
  states: string[];
  final: { last: number; unanswered: SyncUnansweredNumber[] | null };
}

function simulateNumbers(history: NumberHistory): NumberSimulation {
  const numbers = numbersOf(history);
  const states: string[] = [`a row ${history.row}`];
  const observations = history.actions.flatMap((action) => {
    const observation = stepNumbers(numbers, action);
    const kept = keptOf(numbers) ?? [];
    if (kept.some(({ write }) => write === null)) {
      states.push("a number carried two writes");
    }
    if (action.kind === "answer" && kept.length > 0) {
      states.push("an answer left numbers unanswered");
    }
    if (action.kind === "answer" && kept.length === 0) {
      states.push("an answer left none");
    }
    return [observation, { checkpoint: "doubts", value: doubtsOf(numbers) }];
  });
  return {
    observations,
    states,
    final: { last: numbers.last, unanswered: keptOf(numbers) },
  };
}

function numberRow(row: NumberHistory["row"]): SyncOrganisationAggregate {
  return new SyncOrganisationAggregate({
    id: CLIENT,
    props: {
      ...IDENTITY,
      attached: true,
      stage: "live",
      upload: null,
      lastMutationId: 0,
      unanswered: row === "new" ? [] : null,
      provenFrom: null,
      cursor: 0,
      seen: null,
      resend: null,
      resends: { inARow: 0, startedAt: null, owedAt: null, endedAt: null },
      lastSyncedAt: null,
      detachedAt: null,
      leavingAt: null,
    },
    createdAt: new Date(0),
    updatedAt: new Date(0),
  });
}

interface NumberRules {
  sending: (
    row: SyncOrganisationAggregate,
    writes: { id: number; write: string }[],
  ) => boolean;
  doubts: (
    row: SyncOrganisationAggregate,
    write: { id: number; write: string },
  ) => boolean;
  realign: (row: SyncOrganisationAggregate, reached: number) => void;
}

const REAL_RULES: NumberRules = {
  sending: (row, writes) => row.sending(writes),
  doubts: (row, write) => row.doubts(write),
  realign: (row, reached) => {
    row.realign(reached);
  },
};

function numberDriver(rules: NumberRules): Driver<NumberHistory> {
  return (history, observe) => {
    const row = numberRow(history.row);
    for (const action of history.actions) {
      if (action.kind === "send") {
        const changed = rules.sending(
          row,
          action.writes.map((write, index) => ({
            id: row.lastMutationId + 1 + index,
            write,
          })),
        );
        observe("sent", { changed, unanswered: row.unanswered });
      } else {
        rules.realign(row, action.reached);
        observe("answered", {
          last: row.lastMutationId,
          unanswered: row.unanswered,
        });
      }
      observe(
        "doubts",
        FIRST_NUMBERS.flatMap((id) =>
          WRITES.map((write) => ({
            id,
            write,
            doubted: rules.doubts(row, { id, write }),
          })),
        ),
      );
    }
  };
}

const NUMBER_ACTIONS: Record<string, NumberAction> = {
  "send a": { kind: "send", writes: ["a"] },
  "send b": { kind: "send", writes: ["b"] },
  "send a then b": { kind: "send", writes: ["a", "b"] },
  "send b then a": { kind: "send", writes: ["b", "a"] },
  "send nothing": { kind: "send", writes: [] },
  "the server reached 0": { kind: "answer", reached: 0 },
  "the server reached 1": { kind: "answer", reached: 1 },
  "the server reached 2": { kind: "answer", reached: 2 },
};

const NUMBER_ORACLE: Oracle<NumberHistory> = {
  name: "sync organisation numbers",
  owns: OWNS,
  laws: NUMBER_LAWS,
  limits:
    "Numbers go up to 4 and writes are two digests. A number the server reaches may fall below the last one, as an out-of-order answer can; how the push service resends a doubted write is the oracle of the sync engine.",
  checkpoints: {
    sent: "keeps-what-each-number-carries",
    answered: "forgets-only-what-the-server-reached",
    doubts: "doubts-a-number-of-two-writes",
  },
  histories: fc.record({
    row: fc.constantFrom("new" as const, "from an older version" as const),
    actions: fc.array(fc.constantFrom(...Object.values(NUMBER_ACTIONS)), {
      maxLength: MAX_ACTIONS,
    }),
  }),
  constructed: {
    "a lost answer, then another write under the same number": {
      row: "new",
      actions: [
        { kind: "send", writes: ["a"] },
        { kind: "send", writes: ["b"] },
        { kind: "send", writes: ["a"] },
        { kind: "answer", reached: 1 },
        { kind: "send", writes: ["a", "b"] },
        { kind: "answer", reached: 2 },
      ],
    },
    "a row an older version wrote": {
      row: "from an older version",
      actions: [
        { kind: "send", writes: ["a"] },
        { kind: "answer", reached: 1 },
        { kind: "send", writes: ["a"] },
      ],
    },
  },
  model: (history) => simulateNumbers(history).observations,
  driver: numberDriver(REAL_RULES),
  reach: {
    states: [
      "a row new",
      "a row from an older version",
      "a number carried two writes",
      "an answer left numbers unanswered",
      "an answer left none",
    ],
    classify: (history) => simulateNumbers(history).states,
  },
  calibrations: [
    {
      name: "a number never sent is trusted",
      laws: ["doubts-a-number-of-two-writes"],
      driver: numberDriver({
        ...REAL_RULES,
        doubts: (row, write) =>
          row.unanswered?.some(({ id }) => id === write.id) === true &&
          row.doubts(write),
      }),
    },
    {
      name: "an answer forgets every number",
      laws: ["forgets-only-what-the-server-reached"],
      driver: numberDriver({
        ...REAL_RULES,
        realign: (row, reached) => {
          row.realign(FIRST_NUMBERS.length);
          row.realign(reached);
        },
      }),
    },
  ],
};

oracleSuite(NUMBER_ORACLE);

exhaustiveSuite<NumberHistory, NumberHistory["row"], NumberAction>(
  NUMBER_ORACLE,
  {
    starts: { "a new row": "new", "an older row": "from an older version" },
    actions: NUMBER_ACTIONS,
    history: ({ start, actions }) => ({ row: start, actions: [...actions] }),
    admissible: null,
    state: {
      model: (history) => simulateNumbers(history).final,
      observed: (trace) =>
        trace.length === 0 ? "nothing yet" : trace.slice(-2),
    },
  },
);
