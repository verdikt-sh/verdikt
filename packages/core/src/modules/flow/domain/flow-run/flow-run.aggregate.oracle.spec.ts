import { FlowRunEndedEvent } from "@repo/core/modules/flow/domain/flow-run/flow-run-ended.event";
import { FlowRunAggregate } from "@repo/core/modules/flow/domain/flow-run/flow-run.aggregate";
import type { GoneOn } from "@repo/core/modules/flow/domain/flow-run/flow-run.types";
import type { StepRunEntity } from "@repo/core/modules/flow/domain/flow-run/step-run/step-run.entity";
import type {
  FlowSnapshot,
  RunStatus,
  SnapshotStep,
  StepRoute,
} from "@repo/core/modules/flow/domain/flow/flow.types";
import { nullWhenEndedWell } from "@repo/core/test-utils/ended-well-refusal";
import { runsForNothing } from "@repo/core/test-utils/fork-run-testing";
import {
  dispatch,
  type Driver,
  type Handlers,
  type Law,
  type Observation,
  type Oracle,
  oracleSuite,
} from "@repo/core/test-utils/oracle";
import { exhaustiveSuite } from "@repo/core/test-utils/oracle-exhaustive-suite";
import * as fc from "fast-check";

type Kind = "waits" | "goes-on" | "script" | "ask" | "confirmed" | "items";

interface Step {
  kind: Kind;
  needs: boolean;
  reads: boolean;
  loops: boolean;
}

type From = "current" | "before";

type Action =
  | { kind: "next step"; from: From }
  | { kind: "reply ends"; from: From; marker: boolean }
  | { kind: "prompt"; from: From }
  | { kind: "output recorded"; from: From }
  | { kind: "value entered"; from: From }
  | {
      kind: "script ends";
      from: From;
      status: "success" | "failed" | "error";
      out: boolean;
    }
  | { kind: "answered"; from: From; answer: "ok" | "failed" | "maybe" }
  | { kind: "approved"; from: From }
  | { kind: "rejected"; from: From }
  | { kind: "rerun"; from: From }
  | { kind: "skipped"; from: From; to: "one way" | "below" | "first" }
  | { kind: "one more round"; from: From }
  | { kind: "restarted"; index: number }
  | { kind: "paused" }
  | { kind: "resumed" }
  | { kind: "canceled" }
  | { kind: "interrupted" }
  | { kind: "session not created" };

interface History {
  steps: readonly Step[];
  actions: readonly Action[];
}

const LAWS: Law[] = [
  {
    id: "starts-on-the-first-step",
    statement:
      "a launch is one run, running its first step: in the session of the launch, with no session for a script, suspended with none for an ask or a step to approve, and with an item run under it for a foreach",
    authority:
      'ADR-0202: "A run is one row, its steps and its events are rows of their own"; ADR-0211: "Each item is a step run of its own, under the step run of its step"; ADR-0215: "Entering either step sets the run and the step run `suspended`"',
  },
  {
    id: "next-step-hands-over-once-from-its-own-step",
    statement:
      "Next step ends the current step in success and starts the next one, the next item of a foreach first, only from the current step, never from a suspended step, a route stop, a run that is over or the end of the last step; a step without its required output is held instead",
    authority:
      'ADR-0202: "A hand-over ends the step run in `success` and starts the next one `running` in the same save"; ADR-0175: "a step advances only from the step it names"; ADR-0211: "One item at a time"; ADR-0207: "A step whose session or script ends without a required output is held"',
  },
  {
    id: "the-status-follows-the-session",
    statement:
      "a prompt makes a run that is not over running, with the foreach step of an item, the end of a reply makes it wait, or ends it in success on the last step, with the step-done marker for one that goes on by itself",
    authority:
      'ADR-0202: "A run is `running` [...] again each time a prompt is submitted in its current step\'s session", "`waiting` when a reply ends without ending its step, and `success` when its last step ends"',
  },
  {
    id: "a-held-step-goes-on-once-nothing-is-missing",
    statement:
      "an output is kept on the current step, and a held step hands over once the missing value is entered",
    authority:
      'ADR-0207: "entering the value by hand records it as if the step had, and the next step starts once nothing is missing"',
  },
  {
    id: "a-script-goes-on-or-stops-the-run",
    statement:
      "a script that ends well hands over, one that fails follows its table or fails its step and stops the run, one that errors always stops it, and only the script that runs is heard",
    authority:
      'ADR-0216: "The step run ends `failed`, with its log, and the run waits on a failed route stop, with nothing started by itself"; ADR-0208: "a script that exits non-zero fails the run unless its step has a table to follow"',
  },
  {
    id: "a-suspended-step-waits-for-the-user",
    statement:
      "only an answer its buttons name ends an ask, only an approval opens a step to approve, and a rejection ends the run canceled",
    authority:
      'ADR-0215: "nothing ends it but an answer, an approval or a rejection", "An answer that names no button [...] is refused", "Reject ends the run, canceled"',
  },
  {
    id: "a-rerun-plays-the-same-step-run",
    statement:
      "a rerun opens a new attempt of the step a still run waits on, in the same step run and round, and keeps the attempts before it with their session and how they ended, a new session for a step with one and the question again for an ask, never a step that reads an output of a skipped step, and refuses the step that ended well before a pause",
    authority:
      'ADR-0207: "Rerunning it plays the same step run again, at the same round, in a new session for a skill step"; ADR-0247: "Retry stays the same step run at the same round [...] and opens a new attempt"; ADR-0216: "a step that reads an output of a skipped step does not start, and the run waits on a needs stop that only Skip or a restart ends"; ADR-0215: "Entering either step sets the run and the step run `suspended`"; flow GLOSSARY "Rerun the step": "Refused on a step that ended well when its run only waits because it is **Paused**"',
  },
  {
    id: "a-skip-follows-the-next",
    statement:
      "a skip ends a failed, needing or interrupted step canceled with no outputs and goes where its table leads: by its one way, or by the way the user picked when the answer decides, and does nothing when none is picked or the table does not have it; without a table it goes to the step below it in the file; a paused run stays paused, and goes there once resumed; a step that reads an output of it does not start",
    authority:
      'ADR-0247: "With one way on, Skip takes it. When the way depends on the step\'s answer, the page asks, and `SkipStepCommand` carries the step picked. With no `next:`, it is the step below in the file", "Skip on a paused run passes the step and leaves the run paused"; ADR-0216: "a step that reads an output of a skipped step does not start"',
  },
  {
    id: "a-restart-replays-from-a-played-step",
    statement:
      "a restart cancels the step left unfinished and plays a step the run played in a new round, with the args it is given, reopens a run that is over, ends its pause, and is refused while a step runs",
    authority:
      'ADR-0216: "That step and every step after it play again in a new round of each", "The user may change the step args", "A restart is refused while a step runs, and reopens a run that ended"',
  },
  {
    id: "a-loop-goes-back-at-most-max-times",
    statement:
      "a run stops, and says why: failed, needing a skipped step, paused, or at the limit of a loop taken max times since it was entered; one more round goes back once past that limit",
    authority:
      'ADR-0208: "the run counts how many times in a row it took that same way back since the loop was last entered from outside", "One more round goes back once past the limit"; ADR-0216: "the run waits on a needs stop"',
  },
  {
    id: "a-pause-holds-the-next-step",
    statement:
      "a paused run ends its current step and starts no next one until it is resumed, which starts it",
    authority:
      'flow GLOSSARY "Paused": "its current step ends as it would, and no next step starts until it is resumed"; ADR-0216: "Pause holds a run before its next step"',
  },
  {
    id: "a-stop-ends-the-run-canceled",
    statement:
      "a stop cancels the step runs not finished and the run, and keeps the others as they ended",
    authority:
      'ADR-0216: "Stop ends it, canceled", "Stop cancels the unfinished step runs"',
  },
  {
    id: "an-interrupted-run-is-not-over",
    statement:
      "a run found running with no process is interrupted with its step, and any other run is left as it is",
    authority:
      'ADR-0202: "a run still `running` whose current step\'s session has no live claude becomes `interrupted`, with that step run"; ADR-0215: "start-up recovery neither takes back nor interrupts a suspended run"',
  },
  {
    id: "a-session-not-created-is-taken-back",
    statement:
      "a step the app left before its session was created is taken back at the next start and the session before it waits again, with its foreach step; with no session before it, or when the step was started once more or was approved, the step is interrupted with none",
    authority:
      'ADR-0240: "Start-up still takes back a step the app left before its session was created, never one that failed"; ADR-0202: "which waits again"; ADR-0211: "for the first item, removes the foreach step\'s run too"; ADR-0216: "Its run waits with Retry and Skip"; ADR-0247: "A Retry cut before its session was created reads as interrupted, with the earlier attempts kept"',
  },
  {
    id: "each-end-is-told-once",
    statement:
      "a save tells the end of a run that finished, or the step that failed and holds the run, with the loop limit that stopped it there, and nothing of a step that hands over nor of a run the user stopped",
    authority:
      'notification GLOSSARY: "a step that failed says `Failed` [...] or `Needs you` and how often the run went back when the **Loop limit** stopped it there, and a run that ended says `Finished` or `Failed`"; flow-run-control spec "tells nothing when a step ends and the next one starts", "tells a step that failed and holds the run, once", "tells the end of a run that finished, and not the step that finished it", "tells nothing of a run the user stopped"',
  },
];

const LIMITS = [
  "A flow has 1 to 4 steps, a foreach two written items, and a loop goes back to the first step, once.",
  "Next step, a prompt and the end of a reply are asked of a step with a session, as the app does.",
  "A Restart from the step that loops to the step it loops to is counted as a way back, which ADR-0208 leaves open.",
  "That an approved step keeps its approval, interrupted, when its session was not created is read from the recovery service, which takes back no step that was answered; no ADR says it.",
  "The exit of a session, Continue, the end of a run given up and a skip whose answer an earlier step gave are the hand specs'.",
  "The stop on an answer the table does not list, jumps to end, variants, lanes, merges, child runs, workflows, budgets, runs again and the times of the rows are the hand specs'.",
].join(" ");

const MAX = 1;
const ITEMS = ["one", "two"];
const OUTPUT = "out";
const AGAIN = "again";
const AT = new Date("2026-12-01T10:00:00.000Z");
const KINDS: readonly Kind[] = [
  "waits",
  "goes-on",
  "script",
  "ask",
  "confirmed",
  "items",
];

interface Earlier {
  attempt: number;
  session: string | null;
  status: RunStatus | null;
}

interface Row {
  seq: number;
  step: number;
  round: number;
  parent: number | null;
  item: number | null;
  status: RunStatus;
  ended: boolean;
  session: string | null;
  args: string | null;
  attempt: number;
  earlier: readonly Earlier[];
  skippedTo: number | "end" | null;
  isApproved: boolean;
  out: boolean;
  outcome: string | null;
}

type Stop = "failed" | "limit" | "needs" | "paused" | null;

interface World {
  steps: readonly Step[];
  rows: Row[];
  status: RunStatus;
  paused: boolean;
  failed: number | null;
  finished: RunStatus | null;
  states: string[];
  session: string;
}

type Route = { kind: "end" } | { kind: "limit" } | { kind: "step"; to: number };

function hasSession({ kind }: Step): boolean {
  return kind !== "script" && kind !== "ask";
}

function specOf(world: World, row: Row): Step {
  const step = world.steps[row.step];
  if (step === undefined) throw new Error("a row plays a step of its flow");
  return step;
}

function currentOf(world: World): Row {
  const row = world.rows.at(-1);
  if (row === undefined) throw new Error("a run has a step");
  return row;
}

function parentOf(world: World, row: Row): Row | null {
  return world.rows.find(({ seq }) => seq === row.parent) ?? null;
}

function plays(world: World): Row[] {
  return world.rows.filter(({ parent }) => parent === null);
}

function lastPlay(world: World): Row {
  const row = plays(world).at(-1);
  if (row === undefined) throw new Error("a run has a step");
  return row;
}

interface RowChange {
  row: Row;
  status: RunStatus;
}

function isOver({ status }: World): boolean {
  return status === "success" || status === "canceled";
}

function isMissing(world: World, row: Row): boolean {
  const { needs, kind } = specOf(world, row);
  return needs && kind !== "ask" && !row.out;
}

function isHeld({ status, ended }: Row): boolean {
  return status === "waiting" && ended;
}

function readsSkipped(world: World, { step, seq }: Pick<Row, "step" | "seq">) {
  const { reads, kind } = world.steps[step] ?? { reads: false, kind: "script" };
  const before = plays(world).findLast(
    (row) => row.step === step - 1 && row.seq < seq,
  );
  return reads && kind !== "script" && before?.status === "canceled";
}

function isStopped(world: World): boolean {
  const play = lastPlay(world);
  return world.status === "waiting" && play.ended && !isHeld(play);
}

function timesBack(world: World, from: number): number {
  let times = 0;
  for (const [index, { step }] of plays(world).entries()) {
    if (index === 0 || step !== 0) continue;
    const left = plays(world)[index - 1]?.step ?? 0;
    times = left === from ? times + 1 : left > from ? 0 : times;
  }
  return times;
}

function routeOf(
  world: World,
  { play, failed }: { play: Row; failed: boolean },
): Route {
  if (play.skippedTo !== null) {
    return play.skippedTo === "end"
      ? { kind: "end" }
      : { kind: "step", to: play.skippedTo };
  }
  const { loops } = specOf(world, play);
  const answer = play.outcome ?? (failed ? "failed" : "ok");
  if (loops && answer === "failed" && play.status !== "canceled") {
    return timesBack(world, play.step) >= MAX
      ? { kind: "limit" }
      : { kind: "step", to: 0 };
  }
  const to = play.step + 1;
  return to < world.steps.length ? { kind: "step", to } : { kind: "end" };
}

function stopOf(world: World): Stop {
  if (!isStopped(world)) return null;
  const play = lastPlay(world);
  if (play.status === "failed" && readsSkipped(world, play)) return "needs";
  const route = routeOf(world, { play, failed: play.status === "failed" });
  if (route.kind === "limit") return "limit";
  if (play.status === "failed") return "failed";
  return world.paused && route.kind === "step" ? "paused" : null;
}

function ends(world: World, { row, status }: RowChange): void {
  row.status = status;
  row.ended = true;
  if (status === "failed") world.failed ??= row.seq;
}

function marks(world: World, { row, status }: RowChange): void {
  const parent = parentOf(world, row);
  for (const one of parent === null || parent.ended ? [row] : [row, parent]) {
    one.status = status;
    one.ended = false;
  }
}

function closes(world: World, status: RunStatus): void {
  world.status = status;
  world.finished = status;
}

function added(world: World, row: Partial<Row> & Pick<Row, "step">): Row {
  const seq = (world.rows.at(-1)?.seq ?? -1) + 1;
  const full: Row = {
    seq,
    round: plays(world).filter(({ step }) => step === row.step).length,
    parent: null,
    item: null,
    status: "running",
    ended: false,
    session: null,
    args: null,
    attempt: 0,
    earlier: [],
    skippedTo: null,
    isApproved: false,
    out: false,
    outcome: null,
    ...row,
  };
  world.rows.push(full);
  return full;
}

function addedItem(
  world: World,
  { parent, item }: { parent: Row; item: number },
): number {
  return added(world, {
    step: parent.step,
    round: parent.round,
    parent: parent.seq,
    item,
    session: world.session,
    args: parent.args,
  }).seq;
}

function enters(
  world: World,
  { step, args = null }: { step: number; args?: string | null },
): number | null {
  const spec = world.steps[step];
  if (spec === undefined) throw new Error("a run enters a step of its flow");
  if (readsSkipped(world, { step, seq: Number.POSITIVE_INFINITY })) {
    ends(world, { row: added(world, { step }), status: "failed" });
    world.status = "waiting";
    world.states.push("stopped for a skipped step");
    return null;
  }
  const suspends = spec.kind === "ask" || spec.kind === "confirmed";
  world.status = suspends ? "suspended" : "running";
  const row = added(world, {
    step,
    args,
    status: world.status,
    session:
      suspends || spec.kind === "script" || spec.kind === "items"
        ? null
        : world.session,
  });
  return spec.kind === "items"
    ? addedItem(world, { parent: row, item: 0 })
    : row.seq;
}

function goesOn(
  world: World,
  {
    failed = false,
    beyond = false,
  }: { failed?: boolean; beyond?: boolean } = {},
): number | null {
  const row = currentOf(world);
  const parent = parentOf(world, row);
  const status = failed ? "failed" : "success";
  const stopped = isStopped(world);
  if (parent !== null && !stopped) {
    ends(world, { row, status: status });
    if (row.item !== null && row.item + 1 < ITEMS.length) {
      world.status = "running";
      parent.status = "running";
      world.states.push("went on to the next item");
      return addedItem(world, { parent, item: row.item + 1 });
    }
    parent.out = true;
  }
  const play = parent ?? row;
  const route = routeOf(world, { play, failed });
  if (!stopped) ends(world, { row: play, status: status });
  if (route.kind === "end") {
    closes(world, status);
    world.states.push("played to the end");
    return null;
  }
  if (world.paused || (route.kind === "limit" && !beyond)) {
    world.status = "waiting";
    return null;
  }
  if (route.kind === "limit" || route.to === 0) world.states.push("went back");
  return enters(world, { step: route.kind === "step" ? route.to : 0 });
}

function holds(world: World): void {
  const row = currentOf(world);
  row.status = "waiting";
  row.ended = true;
  const parent = parentOf(world, row);
  if (parent !== null) {
    parent.status = "waiting";
    parent.ended = false;
  }
  world.status = "waiting";
  world.states.push("held on a missing output");
}

function cancelsUnfinished(world: World): void {
  const row = currentOf(world);
  if (!row.ended || isHeld(row)) ends(world, { row, status: "canceled" });
  const parent = parentOf(world, row);
  if (parent !== null && !parent.ended) {
    parent.out = true;
    ends(world, { row: parent, status: "canceled" });
  }
}

function isLastOfPlay({ item }: Row): boolean {
  return item === null || item + 1 === ITEMS.length;
}

function canGoOn(world: World, row: Row): boolean {
  return row.session !== null && !isOver(world) && !isStopped(world);
}

function endsTheFlow(world: World, row: Row): boolean {
  const play = parentOf(world, row) ?? row;
  return (
    isLastOfPlay(row) && routeOf(world, { play, failed: false }).kind === "end"
  );
}

function skipTarget(
  world: World,
  { row, to }: { row: Row; to: "one way" | "below" | "first" },
): number | "end" | null {
  const below = row.step + 1 < world.steps.length ? row.step + 1 : "end";
  if (!specOf(world, row).loops) return to === "first" ? null : below;
  if (to === "one way") return null;
  return to === "first" ? 0 : below;
}

function takesBack(
  world: World,
  { row, before }: { row: Row; before: Row },
): void {
  const parent = parentOf(world, row);
  const gone = parent !== null && row.item === 0 ? [parent.seq] : [];
  const removed = new Set([...gone, row.seq]);
  world.rows = world.rows.filter(({ seq }) => !removed.has(seq));
  const play = parentOf(world, before);
  if (play !== null) play.ended = false;
  marks(world, { row: before, status: "waiting" });
  world.status = "waiting";
}

const MODEL: Handlers<Action, World, number | null> = {
  "next step": (world) => {
    const row = currentOf(world);
    if (!canGoOn(world, row) || endsTheFlow(world, row)) return null;
    if (isMissing(world, row)) {
      holds(world);
      return null;
    }
    world.states.push("handed over");
    return goesOn(world);
  },
  "reply ends": (world, { marker }) => {
    const row = currentOf(world);
    if (!canGoOn(world, row)) return null;
    const { kind } = specOf(world, row);
    const waits = kind === "waits" || kind === "confirmed";
    if (endsTheFlow(world, row) && (waits || marker)) {
      if (isMissing(world, row)) {
        holds(world);
        return null;
      }
      return goesOn(world);
    }
    if (world.status === "waiting" && row.status === "waiting") return null;
    marks(world, { row, status: "waiting" });
    world.status = "waiting";
    return null;
  },
  prompt: (world) => {
    const row = currentOf(world);
    if (row.session === null || isOver(world)) return null;
    const parent = parentOf(world, row);
    if (parent !== null) parent.ended = false;
    marks(world, { row, status: "running" });
    world.status = "running";
    return null;
  },
  "output recorded": (world) => {
    const row = currentOf(world);
    if (row.session !== null && !isOver(world)) row.out = true;
    return null;
  },
  "value entered": (world) => {
    const row = currentOf(world);
    if (!isHeld(row) || !isMissing(world, row) || isOver(world)) return null;
    row.out = true;
    return goesOn(world);
  },
  "script ends": (world, { status, out }) => {
    const row = currentOf(world);
    const { kind, loops } = specOf(world, row);
    if (kind !== "script" || row.status !== "running") return null;
    row.out = out;
    if (status === "error" || (status === "failed" && !loops)) {
      ends(world, { row, status: "failed" });
      world.status = "waiting";
      world.states.push("stopped on a failure");
      return null;
    }
    if (status === "success" && isMissing(world, row)) {
      holds(world);
      return null;
    }
    return goesOn(world, { failed: status === "failed" });
  },
  answered: (world, { answer }) => {
    const row = currentOf(world);
    const { kind, loops } = specOf(world, row);
    if (
      kind !== "ask" ||
      row.status !== "suspended" ||
      !(answer === "ok" || (answer === "failed" && loops))
    ) {
      return null;
    }
    row.outcome = answer;
    world.states.push("answered");
    return goesOn(world);
  },
  approved: (world) => {
    const row = currentOf(world);
    const { kind } = specOf(world, row);
    if (kind !== "confirmed" || row.status !== "suspended") return null;
    row.session = world.session;
    row.isApproved = true;
    row.status = "running";
    world.status = "running";
    world.states.push("approved");
    return row.seq;
  },
  rejected: (world) => {
    const row = currentOf(world);
    const { kind } = specOf(world, row);
    if (kind !== "confirmed" || row.status !== "suspended") return null;
    ends(world, { row, status: "canceled" });
    closes(world, "canceled");
    return null;
  },
  rerun: (world) => {
    const row = currentOf(world);
    const isStill =
      world.status === "waiting" || world.status === "interrupted";
    if (!isStill || readsSkipped(world, row)) return null;
    if (stopOf(world) === "paused" && row.status === "success") {
      world.states.push("refused after a step that ended well");
      return null;
    }
    const spec = specOf(world, row);
    const parent = parentOf(world, row);
    if (parent !== null) {
      parent.ended = false;
      parent.skippedTo = null;
    }
    row.earlier = [
      ...row.earlier,
      { attempt: row.attempt, session: row.session, status: row.status },
    ];
    row.attempt += 1;
    row.skippedTo = null;
    world.status = spec.kind === "ask" ? "suspended" : "running";
    marks(world, { row, status: world.status });
    row.session = hasSession(spec) ? world.session : null;
    world.states.push("rerun");
    return row.seq;
  },
  skipped: (world, { to }) => {
    const row = currentOf(world);
    const stop = stopOf(world);
    if (
      world.status !== "interrupted" &&
      stop !== "failed" &&
      stop !== "needs"
    ) {
      return null;
    }
    const target = skipTarget(world, { row, to });
    if (target === null) {
      world.states.push("a skip that names no way on");
      return null;
    }
    const parent = parentOf(world, row);
    for (const one of parent === null ? [row] : [row, parent]) {
      one.out = false;
      one.outcome = null;
      ends(world, { row: one, status: "canceled" });
    }
    world.states.push("skipped");
    (parent ?? row).skippedTo = target;
    if (target === "end") {
      closes(world, "success");
      return null;
    }
    if (world.paused) {
      world.status = "waiting";
      return null;
    }
    if (target === 0) world.states.push("skipped back to the first step");
    return enters(world, { step: target });
  },
  "one more round": (world) => {
    if (stopOf(world) !== "limit") return null;
    world.states.push("one more round");
    return goesOn(world, {
      failed: currentOf(world).status === "failed",
      beyond: true,
    });
  },
  restarted: (world, { index }) => {
    if (
      world.status === "running" ||
      !world.rows.some(({ step }) => step === index)
    ) {
      return null;
    }
    if (isOver(world)) world.states.push("reopened");
    cancelsUnfinished(world);
    world.paused = false;
    const spec = world.steps[index];
    world.states.push("restarted");
    return enters(world, {
      step: index,
      args: spec !== undefined && hasSession(spec) ? AGAIN : null,
    });
  },
  paused: (world) => {
    if (!isOver(world)) world.paused = true;
    return null;
  },
  resumed: (world) => {
    const isWaiting = stopOf(world) === "paused";
    world.paused = false;
    if (!isWaiting) return null;
    world.states.push("resumed");
    const route = routeOf(world, { play: lastPlay(world), failed: false });
    return route.kind === "step" ? enters(world, { step: route.to }) : null;
  },
  canceled: (world) => {
    if (isOver(world)) return null;
    cancelsUnfinished(world);
    closes(world, "canceled");
    return null;
  },
  interrupted: (world) => {
    if (world.status !== "running") return null;
    marks(world, { row: currentOf(world), status: "interrupted" });
    world.status = "interrupted";
    return null;
  },
  "session not created": (world) => {
    const row = currentOf(world);
    if (row.session === null || row.status !== "running") return null;
    const seq = row.item === 0 ? (row.parent ?? 0) - 1 : row.seq - 1;
    const before = world.rows.find((one) => one.seq === seq);
    if (
      row.attempt === 0 &&
      !row.isApproved &&
      before !== undefined &&
      before.session !== null
    ) {
      takesBack(world, { row, before });
      world.states.push("taken back");
      return null;
    }
    row.session = null;
    marks(world, { row, status: "interrupted" });
    world.status = "interrupted";
    world.states.push("interrupted with no session");
    return null;
  },
};

function shown({ rows, status, paused }: World): object {
  return {
    status,
    paused,
    idle: false,
    rows: rows.map(
      ({
        out: _out,
        outcome: _outcome,
        skippedTo: _skippedTo,
        isApproved: _isApproved,
        ...row
      }) => row,
    ),
  };
}

const LAUNCHED = "launched";

type TellableEnd =
  | { run: RunStatus; seq: number }
  | { failed: string; seq: number; isAtLimit: boolean };

function endsTold(world: World): TellableEnd[] {
  const { failed, finished } = world;
  world.failed = null;
  world.finished = null;
  if (finished !== null) {
    return finished === "canceled"
      ? []
      : [{ run: finished, seq: currentOf(world).seq }];
  }
  const row = world.rows.find(({ seq }) => seq === failed);
  if (row === undefined || world.status !== "waiting") return [];
  return [
    {
      failed: stepId(row.step),
      seq: row.seq,
      isAtLimit: stopOf(world) === "limit",
    },
  ];
}

interface Told {
  starts: number | null;
  state: object;
}

function simulate({ steps, actions }: History): {
  world: World;
  observations: Observation[];
} {
  const world: World = {
    steps,
    rows: [],
    status: "running",
    paused: false,
    failed: null,
    finished: null,
    states: [],
    session: LAUNCHED,
  };
  const observations: Observation[] = [];
  const tell = (checkpoint: string, starts: number | null): void => {
    if (isOver(world)) world.paused = false;
    const value: Told = { starts, state: shown(world) };
    observations.push(
      { checkpoint, value },
      { checkpoint: "stop", value: stopOf(world) },
      { checkpoint: "ends told", value: endsTold(world) },
    );
  };
  enters(world, { step: 0 });
  tell(LAUNCHED, null);
  for (const [index, action] of actions.entries()) {
    world.session = `session-${String(index)}`;
    const isPast = "from" in action && action.from === "before";
    tell(
      action.kind,
      isPast ? null : dispatch(MODEL, { subject: world, action }),
    );
  }
  return { world, observations };
}

function stepId(index: number): string {
  return `step-${String(index)}`;
}

const LOOP: StepRoute = {
  answer: null,
  max: MAX,
  next: {
    kind: "table",
    edges: [
      { answer: "ok", to: { kind: "below" } },
      { answer: "failed", to: { kind: "step", id: stepId(0) } },
    ],
  },
};

function snapshotStep(
  { kind, needs, reads, loops }: Step,
  index: number,
): SnapshotStep {
  const outputs = needs
    ? [
        {
          key: OUTPUT,
          type: "text" as const,
          required: true,
          secret: false,
          refresh: null,
          show: true,
        },
      ]
    : null;
  const read =
    reads && index > 0
      ? `\${{ steps.${stepId(index - 1)}.outputs.${OUTPUT} }}`
      : "go";
  const shared = {
    id: stepId(index),
    notify: null,
    foreach: null,
    route: loops ? LOOP : null,
  };
  if (kind === "ask") {
    return {
      ...shared,
      kind: "ask",
      question: read,
      fields: [],
      transition: "goes-on",
      outputs: null,
    };
  }
  if (kind === "script") {
    return {
      ...shared,
      kind: "script",
      confirm: false,
      variantStep: null,
      script: {
        level: "project",
        root: "/code/app",
        path: "scripts/check.sh",
        fingerprint: "f1",
        content: "exit 0\n",
      },
      timeoutMs: 60_000,
      transition: "goes-on",
      outputs,
      secrets: [],
    };
  }
  return {
    ...shared,
    kind: "skill",
    skill: "implement",
    args: read,
    mcp: [],
    tools: [],
    agent: null,
    confirm: kind === "confirmed",
    foreach: kind === "items" ? ITEMS.join("\n") : null,
    variantStep: null,
    transition: kind === "waits" || kind === "confirmed" ? "waits" : "goes-on",
    model: "opus",
    effort: "high",
    session: "new",
    outputs,
  };
}

function snapshotOf(steps: readonly Step[]): FlowSnapshot {
  return {
    name: "ship",
    argument: "the login page",
    argumentSecret: false,
    labels: [],
    inputs: [],
    steps: steps.map((step, index) => snapshotStep(step, index)),
    launch: null,
    skills: null,
    brought: [],
    skillVersions: [],
    toolTrust: null,
    outside: null,
  };
}

interface Play {
  run: FlowRunAggregate;
  seq: number;
  session: string;
}

const PERSON = {
  kind: "person" as const,
  by: null,
  via: null,
  note: null,
  script: null,
};

function startedBy(gone: { kind: string } | GoneOn | null): number | null {
  return gone !== null && "step" in gone ? gone.step.seq : null;
}

function startedStep(step: StepRunEntity | null): number | null {
  return step?.seq ?? null;
}

function runsASession({ run }: Play): boolean {
  return (run.currentStep()?.sessionId ?? null) !== null;
}

function skippedWay(
  run: FlowRunAggregate,
  { seq, to }: { seq: number; to: "one way" | "below" | "first" },
): string | null {
  if (to === "one way") return null;
  const below = (run.path().indexAt(seq) ?? 0) + 1;
  if (to === "first") return stepId(0);
  return below < run.snapshot.steps.length ? stepId(below) : "end";
}

function toldBy(run: FlowRunAggregate): TellableEnd[] {
  return run.endsToTell().map((end) =>
    end instanceof FlowRunEndedEvent
      ? { run: end.props.status, seq: end.props.seq }
      : {
          failed: end.props.step,
          seq: end.props.seq,
          isAtLimit: end.props.limit !== null,
        },
  );
}

const DRIVE: Handlers<Action, Play, number | null> = {
  "next step": (play) =>
    runsASession(play)
      ? startedStep(
          play.run.advance({
            fromSeq: play.seq,
            nextSessionId: play.session,
            at: AT,
          }),
        )
      : null,
  "reply ends": (play, { marker }) => {
    if (runsASession(play)) {
      play.run.replyEnded({ seq: play.seq, marker, at: AT });
    }
    return null;
  },
  prompt: (play) => {
    if (runsASession(play)) {
      play.run.workStarted({ seq: play.seq, at: AT });
    }
    return null;
  },
  "output recorded": (play) => {
    if (runsASession(play)) {
      play.run.recordOutput({
        seq: play.seq,
        output: { key: OUTPUT, value: "it" },
        at: AT,
      });
    }
    return null;
  },
  "value entered": ({ run, seq, session }) =>
    startedBy(
      run.entered({
        seq,
        output: { key: OUTPUT, value: "it" },
        nextSessionId: session,
        at: AT,
      }),
    ),
  "script ends": ({ run, seq, session }, { status, out }) =>
    startedBy(
      run.scriptEnded({
        seq,
        status,
        outputs: out ? { [OUTPUT]: "it" } : {},
        nextSessionId: session,
        at: AT,
      }),
    ),
  answered: ({ run, seq, session }, { answer }) =>
    startedBy(
      run.answered({
        seq,
        answer,
        fields: {},
        answerer: PERSON,
        nextSessionId: session,
        at: AT,
      }),
    ),
  approved: ({ run, seq, session }) =>
    run.approved({ seq, sessionId: session, answerer: PERSON, at: AT })
      ? seq
      : null,
  rejected: ({ run, seq }) => {
    run.rejected({ seq, answerer: PERSON, at: AT });
    return null;
  },
  rerun: ({ run, seq, session }) => {
    const kind = run.path().snapshotStep(seq)?.kind;
    try {
      return startedStep(
        run.rerun({
          seq,
          sessionId: kind === "skill" ? session : null,
          at: AT,
        }),
      );
    } catch (error) {
      return nullWhenEndedWell(error);
    }
  },
  skipped: ({ run, seq, session }, { to }) =>
    startedBy(
      run.skip({
        seq,
        to: skippedWay(run, { seq, to }),
        nextSessionId: session,
        at: AT,
      }),
    ),
  "one more round": ({ run, seq, session }) =>
    startedStep(run.oneMoreRound({ seq, nextSessionId: session, at: AT })),
  restarted: ({ run, session }, { index }) =>
    startedBy(
      run.restart({ index, args: AGAIN, nextSessionId: session, at: AT }),
    ),
  paused: ({ run }) => {
    run.pause(AT);
    return null;
  },
  resumed: ({ run, session }) =>
    startedBy(run.resume({ nextSessionId: session, at: AT })),
  canceled: ({ run }) => {
    run.cancel(AT);
    return null;
  },
  interrupted: ({ run }) => {
    run.interrupt(AT);
    return null;
  },
  "session not created": (play) => {
    if (runsASession(play)) play.run.sessionNotCreated(play.seq, AT);
    return null;
  },
};

function shownRun(run: FlowRunAggregate): object {
  return {
    status: run.status,
    paused: run.isPaused(),
    idle: runsForNothing(run),
    rows: run.steps.map((step) => ({
      seq: step.seq,
      step: run.path().placeOf(step.seq),
      round: step.round,
      parent: step.parentSeq,
      item: step.item?.index ?? null,
      status: step.status,
      ended: step.endedAt !== null,
      session: step.sessionId,
      args: step.args,
      attempt: step.attempt,
      earlier: step.earlier.map(({ attempt, sessionId, status }) => ({
        attempt,
        session: sessionId,
        status,
      })),
    })),
  };
}

type Heard = (action: Action) => Action | null;

function driverWith(heard: Heard): Driver<History> {
  return ({ steps, actions }, observe) => {
    const [first] = steps;
    const run = FlowRunAggregate.start({
      id: "run-1",
      taskId: "task-1",
      parent: null,
      sessionId: first?.kind === "script" ? null : LAUNCHED,
      ref: { level: "project", repoPath: "/code/app", name: "ship" },
      source: { kind: "working-tree" },
      snapshot: snapshotOf(steps),
      at: AT,
    });
    const tell = (checkpoint: string, starts: number | null): void => {
      observe(checkpoint, { starts, state: shownRun(run) });
      observe("stop", run.path().stop()?.kind ?? null);
      observe("ends told", toldBy(run));
      run.saved();
    };
    tell(LAUNCHED, null);
    for (const [index, action] of actions.entries()) {
      const asked = heard(action);
      const current = run.currentStep()?.seq ?? 0;
      const isPast = "from" in action && action.from === "before";
      const play: Play = {
        run,
        seq: isPast ? current - 1 : current,
        session: `session-${String(index)}`,
      };
      tell(
        action.kind,
        asked === null
          ? null
          : dispatch(DRIVE, { subject: play, action: asked }),
      );
    }
  };
}

const from: fc.Arbitrary<From> = fc.oneof(
  { weight: 12, arbitrary: fc.constant("current" as const) },
  { weight: 1, arbitrary: fc.constant("before" as const) },
);

function askedOf<K extends Action["kind"]>(kind: K) {
  return fc.record({ kind: fc.constant(kind), from });
}

const action: fc.Arbitrary<Action> = fc.oneof(
  { weight: 5, arbitrary: askedOf("next step") },
  {
    weight: 3,
    arbitrary: fc.record({
      kind: fc.constant("reply ends" as const),
      from,
      marker: fc.boolean(),
    }),
  },
  { weight: 1, arbitrary: askedOf("prompt") },
  { weight: 3, arbitrary: askedOf("output recorded") },
  { weight: 2, arbitrary: askedOf("value entered") },
  {
    weight: 6,
    arbitrary: fc.record({
      kind: fc.constant("script ends" as const),
      from,
      status: fc.constantFrom("success", "failed", "error"),
      out: fc.boolean(),
    }),
  },
  {
    weight: 5,
    arbitrary: fc.record({
      kind: fc.constant("answered" as const),
      from,
      answer: fc.constantFrom("ok", "failed", "maybe"),
    }),
  },
  { weight: 3, arbitrary: askedOf("approved") },
  { weight: 1, arbitrary: askedOf("rejected") },
  { weight: 2, arbitrary: askedOf("rerun") },
  {
    weight: 4,
    arbitrary: fc.record({
      kind: fc.constant("skipped" as const),
      from,
      to: fc.constantFrom("one way", "below", "first"),
    }),
  },
  { weight: 2, arbitrary: askedOf("one more round") },
  {
    weight: 1,
    arbitrary: fc.record({
      kind: fc.constant("restarted" as const),
      index: fc.nat(3),
    }),
  },
  { weight: 1, arbitrary: fc.constant<Action>({ kind: "paused" }) },
  { weight: 2, arbitrary: fc.constant<Action>({ kind: "resumed" }) },
  { weight: 1, arbitrary: fc.constant<Action>({ kind: "canceled" }) },
  { weight: 1, arbitrary: fc.constant<Action>({ kind: "interrupted" }) },
  {
    weight: 2,
    arbitrary: fc.constant<Action>({ kind: "session not created" }),
  },
);

const PLAIN = { needs: false, reads: false, loops: false };

function flowStep(kind: Kind, traits: Partial<Step> = {}): Step {
  return { ...PLAIN, kind, ...traits };
}

const EVERY_ASKED: Record<string, Action> = {
  "next step": { kind: "next step", from: "current" },
  "next step of the step before": { kind: "next step", from: "before" },
  "reply ends": { kind: "reply ends", from: "current", marker: false },
  "reply ends done": { kind: "reply ends", from: "current", marker: true },
  prompt: { kind: "prompt", from: "current" },
  "output recorded": { kind: "output recorded", from: "current" },
  "value entered": { kind: "value entered", from: "current" },
  "script ends well": {
    kind: "script ends",
    from: "current",
    status: "success",
    out: true,
  },
  "script ends with no output": {
    kind: "script ends",
    from: "current",
    status: "success",
    out: false,
  },
  "script fails": {
    kind: "script ends",
    from: "current",
    status: "failed",
    out: false,
  },
  "answered ok": { kind: "answered", from: "current", answer: "ok" },
  "answered failed": { kind: "answered", from: "current", answer: "failed" },
  approved: { kind: "approved", from: "current" },
  rerun: { kind: "rerun", from: "current" },
  skipped: { kind: "skipped", from: "current", to: "one way" },
  "skipped to the step below": {
    kind: "skipped",
    from: "current",
    to: "below",
  },
  "skipped to the first step": {
    kind: "skipped",
    from: "current",
    to: "first",
  },
  "one more round": { kind: "one more round", from: "current" },
  "restarted from the first step": { kind: "restarted", index: 0 },
  "restarted from the second step": { kind: "restarted", index: 1 },
  paused: { kind: "paused" },
  resumed: { kind: "resumed" },
  canceled: { kind: "canceled" },
  interrupted: { kind: "interrupted" },
  "session not created": { kind: "session not created" },
};

function actionsOf(...names: (keyof typeof EVERY_ASKED)[]): Action[] {
  return names.flatMap((name) => EVERY_ASKED[name] ?? []);
}

const ORACLE: Oracle<History> = {
  name: "flow run",
  owns: [
    "packages/core/src/modules/flow/domain/flow-run/flow-run.aggregate.ts",
    "packages/core/src/modules/flow/domain/flow-run/run-path/run-path.vo.ts",
    "packages/core/src/modules/flow/domain/flow-run/step-runs/step-runs.entity.ts",
  ],
  laws: LAWS,
  limits: LIMITS,
  checkpoints: {
    [LAUNCHED]: "starts-on-the-first-step",
    "next step": "next-step-hands-over-once-from-its-own-step",
    "reply ends": "the-status-follows-the-session",
    prompt: "the-status-follows-the-session",
    "output recorded": "a-held-step-goes-on-once-nothing-is-missing",
    "value entered": "a-held-step-goes-on-once-nothing-is-missing",
    "script ends": "a-script-goes-on-or-stops-the-run",
    answered: "a-suspended-step-waits-for-the-user",
    approved: "a-suspended-step-waits-for-the-user",
    rejected: "a-suspended-step-waits-for-the-user",
    rerun: "a-rerun-plays-the-same-step-run",
    skipped: "a-skip-follows-the-next",
    "one more round": "a-loop-goes-back-at-most-max-times",
    restarted: "a-restart-replays-from-a-played-step",
    paused: "a-pause-holds-the-next-step",
    resumed: "a-pause-holds-the-next-step",
    canceled: "a-stop-ends-the-run-canceled",
    interrupted: "an-interrupted-run-is-not-over",
    "session not created": "a-session-not-created-is-taken-back",
    stop: "a-loop-goes-back-at-most-max-times",
    "ends told": "each-end-is-told-once",
  },
  histories: fc.record({
    steps: fc.array(
      fc.record({
        kind: fc.constantFrom(...KINDS),
        needs: fc.integer({ min: 0, max: 3 }).map((roll) => roll === 0),
        reads: fc.boolean(),
        loops: fc.boolean(),
      }),
      { minLength: 1, maxLength: 4 },
    ),
    actions: fc.array(action, { maxLength: 24 }),
  }),
  constructed: {
    "a loop to its limit, one more round, then out of it": {
      steps: [
        flowStep("waits"),
        flowStep("script", { loops: true }),
        flowStep("waits"),
      ],
      actions: actionsOf(
        "next step",
        "script fails",
        "next step",
        "script fails",
        "one more round",
        "next step",
        "script ends well",
        "reply ends",
      ),
    },
    "a step skipped while paused, and the one that reads it": {
      steps: [
        flowStep("script"),
        flowStep("waits", { reads: true }),
        flowStep("waits"),
      ],
      actions: actionsOf(
        "paused",
        "script fails",
        "skipped",
        "resumed",
        "rerun",
        "skipped",
        "reply ends",
        "restarted from the first step",
      ),
    },
    "a step after the items, taken back": {
      steps: [flowStep("items"), flowStep("waits")],
      actions: actionsOf(
        "next step",
        "session not created",
        "next step",
        "next step",
        "session not created",
        "next step",
      ),
    },
    "a session not created after a script, retried": {
      steps: [
        flowStep("script"),
        flowStep("waits", { needs: true }),
        flowStep("ask"),
      ],
      actions: actionsOf(
        "script ends well",
        "session not created",
        "rerun",
        "next step",
        "value entered",
        "answered ok",
      ),
    },
    "a step to approve, then a question answered while paused": {
      steps: [flowStep("confirmed"), flowStep("ask"), flowStep("waits")],
      actions: actionsOf(
        "approved",
        "next step",
        "paused",
        "answered ok",
        "rerun",
        "answered ok",
        "resumed",
        "canceled",
        "restarted from the second step",
      ),
    },
  },
  model: (history) => simulate(history).observations,
  driver: driverWith((one) => one),
  reach: {
    states: [
      "handed over",
      "went on to the next item",
      "went back",
      "held on a missing output",
      "stopped on a failure",
      "stopped for a skipped step",
      "answered",
      "approved",
      "rerun",
      "refused after a step that ended well",
      "skipped",
      "a skip that names no way on",
      "skipped back to the first step",
      "one more round",
      "restarted",
      "reopened",
      "resumed",
      "taken back",
      "interrupted with no session",
      "played to the end",
    ],
    classify: (history) => simulate(history).world.states,
  },
  calibrations: [
    {
      name: "a run that does not hear the pause",
      laws: ["a-pause-holds-the-next-step"],
      driver: driverWith((one) => (one.kind === "paused" ? null : one)),
    },
    {
      name: "a script that errors heard as one that ends well",
      laws: ["a-script-goes-on-or-stops-the-run"],
      driver: driverWith((one) =>
        one.kind === "script ends" ? { ...one, status: "success" } : one,
      ),
    },
    {
      name: "a session not created left as it is",
      laws: ["a-session-not-created-is-taken-back"],
      driver: driverWith((one) =>
        one.kind === "session not created" ? null : one,
      ),
    },
    {
      name: "a restart always from the first step",
      laws: ["a-restart-replays-from-a-played-step"],
      driver: driverWith((one) =>
        one.kind === "restarted" ? { ...one, index: 0 } : one,
      ),
    },
  ],
};

oracleSuite(ORACLE);

function withoutSessions(world: World): object {
  return {
    steps: world.steps,
    status: world.status,
    paused: world.paused,
    rows: world.rows.map((row) => ({ ...row, session: row.session !== null })),
  };
}

function isTold(value: unknown): value is Told {
  return typeof value === "object" && value !== null && "starts" in value;
}

exhaustiveSuite<History, readonly Step[], Action>(ORACLE, {
  starts: {
    "two sessions": [flowStep("goes-on"), flowStep("waits")],
    "a loop of a script": [
      flowStep("waits"),
      flowStep("script", { loops: true }),
    ],
    "a script and its reader": [
      flowStep("script", { needs: true }),
      flowStep("waits", { reads: true }),
      flowStep("waits"),
    ],
    "items between two sessions": [
      flowStep("waits"),
      flowStep("items"),
      flowStep("goes-on"),
    ],
    "a question that loops": [
      flowStep("confirmed"),
      flowStep("ask", { loops: true, reads: true }),
      flowStep("waits"),
    ],
  },
  actions: EVERY_ASKED,
  history: ({ start, actions }) => ({ steps: start, actions }),
  admissible: null,
  state: {
    model: (history) => withoutSessions(simulate(history).world),
    observed: (trace) => {
      const last = trace.map(({ value }) => value).findLast(isTold);
      return JSON.parse(
        JSON.stringify(last?.state ?? null).replaceAll(
          /"session":"[^"]*"/gu,
          '"session":true',
        ),
      ) as unknown;
    },
  },
});
