import type { FlowRunAggregate } from "@repo/core/modules/flow/domain/flow-run/flow-run.aggregate";
import type { VariantRequest } from "@repo/core/modules/flow/domain/flow-run/flow-run.types";
import type { SnapshotStep } from "@repo/core/modules/flow/domain/flow/flow.types";
import { nullWhenEndedWell } from "@repo/core/test-utils/ended-well-refusal";
import {
  FORK_OUTPUT,
  forkChoose,
  type ForkRow,
  forkRowsOf,
  forkScript,
  forkSkill,
  forkStep,
  launchedFork,
  runsForNothing,
} from "@repo/core/test-utils/fork-run-testing";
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

interface Fork {
  own: boolean;
  skill: boolean;
  needs: boolean;
  list: keyof typeof LISTS;
}

type Action =
  | { kind: "ready"; failing: readonly number[] }
  | { kind: "not ready" }
  | { kind: "script ends"; item: number; ok: boolean; out: boolean }
  | { kind: "output"; item: number }
  | { kind: "reply ends"; item: number }
  | { kind: "next step"; item: number }
  | { kind: "prompt"; item: number }
  | { kind: "not started"; item: number }
  | { kind: "session not created"; item: number }
  | { kind: "budget"; item: number }
  | { kind: "set aside"; ok: boolean }
  | { kind: "answered"; item: number }
  | { kind: "kept"; ok: boolean }
  | { kind: "ship ends"; ok: boolean }
  | { kind: "retry"; item: number | null }
  | { kind: "skip"; item: number | null }
  | { kind: "stop" }
  | { kind: "pause" }
  | { kind: "resume" }
  | { kind: "restart"; index: number }
  | { kind: "app starts again" };

interface History {
  fork: Fork;
  actions: readonly Action[];
}

interface Row extends ForkRow {
  needing: boolean;
}

type Work = "starting" | "setting aside" | "keeping" | null;

interface World {
  fork: Fork;
  rows: Row[];
  status: string;
  paused: boolean;
  work: Work;
  waitsForResume: boolean;
  winner: string | null;
  states: string[];
}

const STEPS = ["tries", "pick", "ship"] as const;
const LISTS = {
  two: ["a", "b"],
  "too many": ["1", "2", "3", "4", "5", "6", "7"],
  "one name twice": ["a", "a"],
} as const;

const LABELS = LISTS.two;
const AT = new Date("2026-12-01T10:05:00.000Z");
const PERSON = {
  kind: "person" as const,
  by: null,
  via: null,
  note: null,
  script: null,
};

const LAWS: Law[] = [
  {
    id: "variants-wait-for-their-start",
    statement:
      "no variant plays before the start snapshot is taken; then a shared step plays its first variant and an own step every lane at once, a lane whose worktree could not be made failing alone with the reason and no session; a start that failed holds the step with its reason",
    authority:
      'ADR-0224: "Before its first variant, the worktree is captured into a snapshot commit"; ADR-0226: "`workspace: own` plays every item of a foreach step at once", "A lane does not start before its lane worktree is ready; a lane worktree that could not be made fails its lane with the reason"; ADR-0240: "A next step whose session cannot be created is therefore kept, failed"',
  },
  {
    id: "a-command-reaches-one-variant",
    statement:
      "a script's end, a reply, a prompt, a Next step or an output touches the one variant it names, and nothing once that variant ended; a lane that ends starts no other",
    authority:
      'ADR-0226: "a step-level command (a script end, a budget reached, a Skip, a Retry) reaches one lane, and the step goes on only once every lane has ended", "A lane\'s `Next step` ends that lane only"; ADR-0224: "After each variant, whatever its end, its changes are set aside"',
  },
  {
    id: "a-variant-without-its-output-is-held",
    statement:
      "a variant that ends without a required output is held, lane or not, and ends once the value is there",
    authority:
      'ADR-0207: "A step whose session or script ends without a required output is held: it is not done, the flow does not go on", "entering the value by hand records it as if the step had, and the next step starts once nothing is missing"',
  },
  {
    id: "a-budget-ends-its-variant-alone",
    statement:
      "a budget reached ends the running variant that reached it as a success, whatever output it lacks, a script variant only once its script is over, however it ended, and the run goes on",
    authority:
      'ADR-0244: "The step notes that the budget is reached and stops the script, and the variant ends, as a success, once the script module says the script is over"; ADR-0224: "At the limit [...] the item ends a success without its required outputs, `budget_reached_at` is set [...] the variant is set aside like the others and the run goes on with the next one"',
  },
  {
    id: "set-aside-before-anything-else",
    statement:
      "each variant is set aside, whatever its end, before the next one plays, and the lanes together once the last one ended; the step then goes on when one variant at least succeeded, is passed as skipped when every one was skipped, and else is held as failed; work that could not be set aside holds the step with the reason",
    authority:
      'ADR-0224: "After each variant, whatever its end, its changes are set aside and the worktree goes back to the start"; ADR-0226: "Once every lane has ended, each one\'s work is set aside"; ADR-0247: "a variant that fails, or that the user skips, leaves the choice and the next one plays; the step fails only when no variant succeeded"',
  },
  {
    id: "the-answer-is-kept-before-the-next-step",
    statement:
      "the choose step waits for a person, who can pick no variant that failed or was skipped, then for its winner to be merged; a conflict fails it, held, and the step after starts only once the winner is kept",
    authority:
      'ADR-0247: "The choice card still shows it, marked "set aside" and not selectable"; ADR-0224: "When the choose is answered, `git merge-tree --write-tree` merges the winner\'s commit", "A conflict fails the choose step without writing anything"; ADR-0215: "Entering either step sets the run and the step run `suspended`"',
  },
  {
    id: "a-retry-plays-what-did-not-end-well",
    statement:
      "Retry plays again the variant the run waits on, or every lane that failed or was cut off and the held lane it names, each in the same row, in a new session, with its budget whole; when variants played one after another all left the choice, it plays the step again in a new round; when only the git work failed it asks for that work again, and it does nothing when nothing is to play again, nor on a step that ended well before a pause",
    authority:
      'ADR-0226: "Retry plays every failed lane again"; ADR-0224: "Retry starts the Keep again"; ADR-0216: "Retry reruns the same step run at the same round"; flow GLOSSARY "Rerun the step": "started once more"',
  },
  {
    id: "a-session-not-created-stops-its-variant",
    statement:
      "a variant the app left before its session was created is found interrupted at the next start with no session, alone when it is a lane, and what was set aside before it stays",
    authority:
      'ADR-0240: "Start-up still takes back a step the app left before its session was created, never one that failed"; ADR-0244: "Every lane that still ran is interrupted; a lane that waits for the user keeps waiting"; ADR-0224: "After each variant, whatever its end, its changes are set aside and the worktree goes back to the start"',
  },
  {
    id: "a-step-that-cannot-fork-says-why",
    statement:
      "a step with more lanes than the cap, or two variants of one name, stops before any starts, with the reason, at its start, on Retry and on Restart alike",
    authority:
      'ADR-0226: "A flow keeps at most 6 lane worktrees at once"; ADR-0216: "A failed step stops its run; the run does not fail"',
  },
  {
    id: "a-start-that-failed-fails-its-variant",
    statement:
      "a variant that cannot start, on Retry too, is kept failed with the reason and no session, alone when it is a lane, and Retry starts that variant",
    authority:
      'ADR-0240: "Each place that starts or moves a step fails it when it cannot, with a reason the user reads next to the step", "A next step whose session cannot be created is therefore kept, failed, instead of being taken back", "Retry starts that step, and not the one before it"; ADR-0244: "A step that plays a lane whose worktree is gone [...] fails and says to restart the run from the step that started the lanes"',
  },
  {
    id: "a-skip-passes-one-variant-or-the-step",
    statement:
      "Skip on a variant cut off passes that variant alone and the others go on, and does nothing on one that ended; on a step stopped before each variant had its turn or with one that succeeded, it goes on with them; on the step, or on one whose variants all left the choice, it ends the step with every variant not ended and goes to the step below, which is stopped when it reads the skipped one; on a paused run nothing starts until Resume",
    authority:
      'ADR-0247: "Skip on a variant passes that variant alone, and a variant that ended has no Skip", "Skip on one variant of a paused run passes that variant, and nothing starts until Resume, the variants left of that step included"; flow-run-variants spec "goes on with the variants that succeeded when a step stopped on one that failed is skipped", "plays the variants left when a step stopped on its first one is skipped"; ADR-0216: "a step that reads an output of a skipped step does not start"',
  },
  {
    id: "a-stop-cancels-every-unfinished-variant",
    statement:
      "Stop ends the run canceled, and with it every step run not ended, each lane included; what ended keeps its status",
    authority:
      'ADR-0216: "Stop cancels the unfinished step runs"; ADR-0226: "The flow run holds several live step runs while lanes play"',
  },
  {
    id: "a-pause-holds-the-step-after",
    statement:
      "Pause changes no variant under way and holds the step after theirs until the run is resumed",
    authority:
      'ADR-0216: "Pause holds a run before its next step", "the step under way ends as it would"',
  },
  {
    id: "a-restart-plays-a-new-round",
    statement:
      "Restart is refused while the run runs; else it cancels what is not ended and plays the step again in a new round, from a new start",
    authority:
      'ADR-0216: "That step and every step after it play again in a new round of each", "A restart is refused while a step runs, and reopens a run that ended"; ADR-0224: "`<id>.2`, `<id>.3` and so on for a later round"',
  },
  {
    id: "the-app-interrupts-only-what-ran",
    statement:
      "when the app starts again, every variant found running is interrupted and no other row changes; git work under way is asked again, and a run that waits keeps waiting",
    authority:
      'ADR-0216: "At start-up, a step found running with no process is Interrupted"; ADR-0224: "A request asked twice finds its work already done and answers the same"; ADR-0215: "A suspension survives a restart"',
  },
];

const LIMITS = [
  "Two variants, then a choose step a person answers, then a script; the judge, the kept results of another A/B, the routes, the steps' texts and the lane limit are the hand specs'.",
  "The git work is an answer the driver gives; its files are the variant module's.",
  "A Next step, a prompt, a reply and an output come from the session of a variant, as the app asks them, and an output is asked of a variant not ended.",
  "While one lane runs the run runs; when none does, one cut off leaves the run interrupted, which ADR-0226 does not say and is read from the glossary's Interrupted.",
  "The app starting again is played as FlowRunRecoveryService does it: nothing while git work is asked, else the interruption.",
].join(" ");

function stepsOf({ own, skill, needs, list }: Fork): SnapshotStep[] {
  return [
    forkStep(skill ? forkSkill("tries") : forkScript("tries"), {
      labels: LISTS[list === "too many" && !own ? "two" : list],
      workspace: own ? "own" : "shared",
      needs,
    }),
    forkChoose("tries"),
    forkScript("ship"),
  ];
}

function isHeld(row: Row): boolean {
  return row.status === "waiting" && row.ended;
}

function isLive(row: Row): boolean {
  return !row.ended || isHeld(row);
}

function isOver({ status }: World): boolean {
  return status === "success" || status === "canceled";
}

function playOf(world: World): Row {
  const play = world.rows.findLast((row) => row.parent === null);
  if (play === undefined) throw new Error("the model plays no step");
  return play;
}

function lastTries(world: World): Row {
  const play = world.rows.findLast(
    (row) => row.parent === null && row.step === "tries",
  );
  if (play === undefined) throw new Error("the model played no variant step");
  return play;
}

function itemsOf(world: World, play = playOf(world)): Row[] {
  return world.rows.filter((row) => row.parent === play.seq);
}

function added(
  world: World,
  row: Pick<Row, "step" | "status"> & Partial<Row>,
): Row {
  const round = world.rows.filter(
    (one) => one.parent === null && one.step === row.step,
  ).length;
  const made: Row = {
    seq: world.rows.length,
    parent: null,
    item: null,
    ended: false,
    session: false,
    recorded: false,
    explained: false,
    budget: false,
    needing: false,
    round,
    ...row,
  };
  world.rows.push(made);
  return made;
}

function plays(world: World, item: number): Row {
  const play = playOf(world);
  play.status = "running";
  return added(world, {
    step: "tries",
    status: "running",
    parent: play.seq,
    item,
    round: play.round,
    session: world.fork.skill,
  });
}

function cannotFork({ own, list }: Fork): boolean {
  return list === "one name twice" || (list === "too many" && own);
}

function enters(world: World, index: number): void {
  world.status = "running";
  if (index === 0 && cannotFork(world.fork)) {
    added(world, {
      step: "tries",
      status: "failed",
      ended: true,
      explained: true,
    });
    world.status = "waiting";
    world.states.push("a step that cannot fork");
  } else if (index === 0) {
    added(world, { step: "tries", status: "running" });
    world.work = "starting";
  } else if (index === 2) {
    added(world, { step: "ship", status: "running" });
  } else if (lastTries(world).status === "canceled") {
    added(world, {
      step: "pick",
      status: "failed",
      ended: true,
      needing: true,
    });
    world.status = "waiting";
    world.states.push("stopped for the skipped variants");
  } else {
    added(world, { step: "pick", status: "suspended" });
    world.status = "suspended";
  }
}

function indexOf(play: Row): number {
  return STEPS.findIndex((id) => id === play.step);
}

function goesBelow(world: World): void {
  const index = indexOf(playOf(world));
  if (index === STEPS.length - 1) {
    world.status = "success";
    world.states.push("played to the end");
  } else if (world.paused) {
    world.status = "waiting";
    world.states.push("held by the pause");
  } else {
    enters(world, index + 1);
  }
}

function ends(row: Row, status: string): void {
  row.status = status;
  row.ended = true;
}

function settles(world: World, row: Row): void {
  const play = playOf(world);
  const live = itemsOf(world).filter(isLive);
  const status = !world.fork.own
    ? row.status
    : live.some((one) => one.status === "running")
      ? "running"
      : live.some((one) => one.status === "interrupted")
        ? "interrupted"
        : "waiting";
  play.status = status;
  play.ended = false;
  world.status = status;
}

function variantEnds(world: World, row: Row): void {
  if (world.fork.own && itemsOf(world).some(isLive)) {
    world.states.push("a lane ended before the others");
    settles(world, row);
    return;
  }
  const play = playOf(world);
  play.status = "running";
  world.status = "running";
  world.work = "setting aside";
}

function endsOrHolds(world: World, row: Row): void {
  if (world.fork.needs && !row.recorded) {
    ends(row, "waiting");
    settles(world, row);
    world.states.push("a variant held");
    return;
  }
  ends(row, "success");
  variantEnds(world, row);
}

function liveItem(world: World, item: number): Row | null {
  if (isOver(world) || playOf(world).step !== "tries") return null;
  const items = itemsOf(world);
  const row = world.fork.own ? items[item] : items.at(-1);
  return row !== undefined && isLive(row) ? row : null;
}

function ofSession(world: World, item: number): Row | null {
  const row = world.fork.skill ? liveItem(world, item) : null;
  return row?.session === true ? row : null;
}

function isStopped(world: World): boolean {
  const play = playOf(world);
  return world.status === "waiting" && play.ended && !isHeld(play);
}

function stopOf(world: World): string | null {
  if (!isStopped(world)) return null;
  const play = playOf(world);
  if (play.needing && play.status === "failed") return "needs";
  if (play.status === "failed") return "failed";
  return world.paused && play.step !== "ship" ? "paused" : null;
}

function startsAgain(row: Row): void {
  row.status = "running";
  row.ended = false;
  row.explained = false;
  row.budget = false;
}

function lanesAgain(world: World, asked: number | null): void {
  const play = playOf(world);
  const again = itemsOf(world).filter(
    (row) =>
      row.status === "failed" ||
      row.status === "interrupted" ||
      (isHeld(row) && (asked === null || row.item === asked)),
  );
  if (again.length === 0 && play.status !== "failed") return;
  for (const row of again) {
    startsAgain(row);
    row.session = world.fork.skill;
  }
  startsAgain(play);
  world.status = "running";
  if (again.length === 0) {
    world.work = "setting aside";
    world.states.push("set aside again");
  } else {
    world.states.push("lanes played again");
  }
}

function hasNoneLeft(items: readonly Row[]): boolean {
  return (
    items.length === LABELS.length &&
    items.every(({ status }) => status !== "success")
  );
}

function skipsVariant(world: World, row: Row): void {
  const play = playOf(world);
  if (!play.ended) {
    if (row.ended) {
      world.states.push("no skip on a variant that ended");
      return;
    }
    ends(row, "canceled");
    row.recorded = false;
    world.states.push("one variant skipped");
    if (world.fork.own) {
      variantEnds(world, row);
      return;
    }
  }
  play.status = "running";
  play.ended = false;
  play.explained = false;
  world.waitsForResume = world.paused && !world.fork.own;
  world.status = world.waitsForResume ? "waiting" : "running";
  world.work = "setting aside";
  world.states.push(
    world.waitsForResume
      ? "a skip that waits for Resume"
      : "goes on after a skip",
  );
}

function endsUnfinished(world: World): void {
  world.waitsForResume = false;
  const play = playOf(world);
  for (const row of [...itemsOf(world), play]) {
    if (isLive(row)) ends(row, "canceled");
  }
  world.work = null;
}

const PLAYED: Handlers<Action, World, void> = {
  ready: (world, { failing }) => {
    if (world.work !== "starting") return;
    world.work = null;
    if (!world.fork.own) {
      plays(world, 0);
      return;
    }
    for (const index of LABELS.keys()) {
      const lane = plays(world, index);
      if (failing.includes(index)) {
        ends(lane, "failed");
        lane.session = false;
        lane.explained = true;
        world.states.push("a lane with no worktree");
      }
    }
    if (failing.length === LABELS.length) world.work = "setting aside";
  },
  "not ready": (world) => {
    if (world.work !== "starting") return;
    const play = playOf(world);
    world.work = null;
    ends(play, "failed");
    play.explained = true;
    world.status = "waiting";
  },
  "script ends": (world, { item, ok, out }) => {
    const row = world.fork.skill ? null : liveItem(world, item);
    if (row?.status !== "running") return;
    row.recorded = world.fork.needs && out;
    if (row.budget) {
      ends(row, "success");
      variantEnds(world, row);
      return;
    }
    if (ok) {
      endsOrHolds(world, row);
      return;
    }
    ends(row, "failed");
    variantEnds(world, row);
  },
  output: (world, { item }) => {
    const row = liveItem(world, item);
    if (row === null || !world.fork.needs) return;
    if (isHeld(row)) {
      row.recorded = true;
      ends(row, "success");
      variantEnds(world, row);
      return;
    }
    if (row.session) row.recorded = true;
  },
  "reply ends": (world, { item }) => {
    const row = ofSession(world, item);
    if (row === null || row.status === "waiting") return;
    row.status = "waiting";
    settles(world, row);
  },
  "next step": (world, { item }) => {
    const row = ofSession(world, item);
    if (row !== null) endsOrHolds(world, row);
  },
  prompt: (world, { item }) => {
    const row = ofSession(world, item);
    if (row === null) return;
    row.status = "running";
    row.ended = false;
    settles(world, row);
  },
  "not started": (world, { item }) => {
    const row = liveItem(world, item);
    if (row === null || row.ended) return;
    row.session = false;
    row.explained = true;
    ends(row, "failed");
    variantEnds(world, row);
    world.states.push("a variant not started");
  },
  "session not created": (world, { item }) => {
    const row = ofSession(world, item);
    if (row?.status !== "running") return;
    row.session = false;
    row.status = "interrupted";
    settles(world, row);
    world.states.push(
      row.item === 0 ? "no session" : "no session after a variant set aside",
    );
  },
  budget: (world, { item }) => {
    const row = liveItem(world, item);
    if (row?.status !== "running" || row.budget) return;
    row.budget = true;
    world.states.push("a budget reached");
    if (!world.fork.skill) return;
    ends(row, "success");
    variantEnds(world, row);
  },
  "set aside": (world, { ok }) => {
    if (world.work !== "setting aside" || world.waitsForResume) return;
    const play = playOf(world);
    const items = itemsOf(world);
    const last = items.at(-1);
    world.work = null;
    if (!ok) (world.fork.own ? play : (last ?? play)).explained = true;
    if (!ok) {
      ends(play, "failed");
      world.status = "waiting";
      world.states.push("stopped on the variants");
    } else if (items.length < LABELS.length) {
      plays(world, items.length);
      world.states.push("the next variant");
    } else if (items.every(({ status }) => status === "canceled")) {
      ends(play, "canceled");
      world.states.push("every variant skipped");
      goesBelow(world);
    } else if (items.every(({ status }) => status !== "success")) {
      ends(play, "failed");
      world.status = "waiting";
      world.states.push("every variant left the choice");
    } else {
      if (items.some(({ status }) => status !== "success")) {
        world.states.push("went on without a variant");
      }
      ends(play, "success");
      goesBelow(world);
    }
  },
  answered: (world, { item }) => {
    const { seq } = lastTries(world);
    const isOffered = world.rows.some(
      (row) =>
        row.parent === seq && row.item === item && row.status === "success",
    );
    if (world.status !== "suspended") return;
    if (!isOffered) {
      world.states.push("a variant that cannot be picked");
      return;
    }
    playOf(world).status = "running";
    world.status = "running";
    world.work = "keeping";
    world.winner = LABELS[item] ?? null;
  },
  kept: (world, { ok }) => {
    if (world.work !== "keeping") return;
    const play = playOf(world);
    world.work = null;
    if (ok) {
      ends(play, "success");
      goesBelow(world);
      return;
    }
    ends(play, "failed");
    play.explained = true;
    world.status = "waiting";
    world.states.push("a winner in conflict");
  },
  "ship ends": (world, { ok }) => {
    const play = playOf(world);
    if (play.step !== "ship" || play.status !== "running" || isOver(world)) {
      return;
    }
    ends(play, ok ? "success" : "failed");
    if (ok) goesBelow(world);
    else world.status = "waiting";
  },
  retry: (world, { item }) => {
    const play = playOf(world);
    const isStill =
      world.status === "waiting" || world.status === "interrupted";
    if (!isStill || play.needing) return;
    if (stopOf(world) === "paused" && play.status === "success") {
      world.states.push("refused after a step that ended well");
      return;
    }
    if (play.step === "tries" && cannotFork(world.fork)) {
      ends(play, "failed");
      world.states.push("a step that still cannot fork");
      return;
    }
    const items = itemsOf(world);
    if (world.fork.own && items.length > 0) {
      lanesAgain(world, item);
      return;
    }
    if (play.status === "failed" && hasNoneLeft(items)) {
      world.states.push("every variant played again");
      enters(world, 0);
      return;
    }
    const row = items.at(-1) ?? play;
    if (world.waitsForResume) {
      world.waitsForResume = false;
      world.work = null;
    }
    startsAgain(row);
    row.session = world.fork.skill && row.item !== null;
    play.status = "running";
    play.ended = false;
    world.status = "running";
    if (play.step === "pick") world.work = "keeping";
    if (play.step === "tries" && items.length === 0) world.work = "starting";
    world.states.push("retried");
  },
  skip: (world, { item }) => {
    const stop = stopOf(world);
    if (
      world.status !== "interrupted" &&
      stop !== "failed" &&
      stop !== "needs"
    ) {
      return;
    }
    const play = playOf(world);
    const items = itemsOf(world);
    const asked = world.fork.own
      ? item === null
        ? null
        : items[item]
      : items.at(-1);
    if (asked === undefined && (world.fork.own || items.length > 0)) return;
    if (asked && !(play.ended && hasNoneLeft(items))) {
      skipsVariant(world, asked);
      return;
    }
    const skipped = world.fork.own ? items.filter(isLive) : [];
    for (const row of [...skipped, play]) {
      ends(row, "canceled");
      row.recorded = false;
    }
    world.states.push("skipped");
    goesBelow(world);
  },
  stop: (world) => {
    if (isOver(world)) return;
    endsUnfinished(world);
    world.status = "canceled";
    world.states.push("stopped by the user");
  },
  pause: (world) => {
    if (!isOver(world)) world.paused = true;
  },
  resume: (world) => {
    const isWaiting = stopOf(world) === "paused";
    world.paused = false;
    if (world.waitsForResume) {
      world.waitsForResume = false;
      world.status = "running";
      return;
    }
    if (isWaiting) goesBelow(world);
  },
  restart: (world, { index }) => {
    const isPlayed = world.rows.some(({ step }) => step === STEPS[index]);
    if (world.status === "running" || !isPlayed) return;
    endsUnfinished(world);
    world.paused = false;
    world.states.push("restarted");
    enters(world, index);
  },
  "app starts again": (world) => {
    const play = playOf(world);
    if (world.work !== null) {
      world.states.push("git work asked again");
      return;
    }
    if (world.status !== "running") return;
    for (const row of [...itemsOf(world), play]) {
      if (row.status === "running") row.status = "interrupted";
    }
    world.status = "interrupted";
    world.states.push("interrupted");
  },
};

function shownRequest(world: World): object | null {
  if (world.work === null || world.waitsForResume) return null;
  const play = playOf(world);
  if (world.work === "starting") return { kind: "starting", seq: play.seq };
  if (world.work === "keeping") {
    return { kind: "keeping", seq: play.seq, winner: world.winner };
  }
  const items = itemsOf(world);
  return world.fork.own
    ? {
        kind: "setting-aside-lanes",
        seq: play.seq,
        lanes: items.map(({ seq, status }) => ({
          seq,
          failed: status === "failed",
        })),
      }
    : { kind: "setting-aside", seq: items.at(-1)?.seq ?? null };
}

function shownWorld(world: World): object {
  return {
    status: world.status,
    paused: world.paused,
    idle: false,
    rows: world.rows.map(({ needing: _needing, ...row }) => ({ ...row })),
    request: shownRequest(world),
    stop: stopOf(world),
    closes:
      isOver(world) &&
      world.fork.own &&
      world.rows.some(({ item }) => item !== null),
  };
}

function checkpointOf({ kind }: Action, fork: Fork): string {
  return cannotFork(fork) && (kind === "retry" || kind === "restart")
    ? "a step that cannot fork again"
    : kind;
}

function simulate({ fork, actions }: History): {
  world: World;
  observations: Observation[];
} {
  const world: World = {
    fork,
    rows: [],
    status: "running",
    paused: false,
    work: null,
    waitsForResume: false,
    winner: null,
    states: [],
  };
  enters(world, 0);
  const observations = [
    { checkpoint: "launched", value: structuredClone(shownWorld(world)) },
  ];
  for (const action of actions) {
    const checkpoint = checkpointOf(action, fork);
    dispatch(PLAYED, { subject: world, action });
    if (isOver(world)) world.paused = false;
    observations.push({
      checkpoint,
      value: structuredClone(shownWorld(world)),
    });
  }
  return { world, observations };
}

function requestOf(request: VariantRequest | null): object | null {
  if (request === null) return null;
  const { kind, seq } = request;
  if (request.kind === "keeping") {
    return { kind, seq, winner: request.winner?.label ?? null };
  }
  return request.kind === "setting-aside-lanes"
    ? {
        kind,
        seq,
        lanes: request.lanes.map(({ seq: lane, failed }) => ({
          seq: lane,
          failed,
        })),
      }
    : { kind, seq };
}

function shownRun(run: FlowRunAggregate): object {
  return {
    status: run.status,
    paused: run.isPaused(),
    idle: runsForNothing(run),
    rows: forkRowsOf(run),
    request: requestOf(run.variantRequest()),
    stop: run.path().stop()?.kind ?? null,
    closes: run.closingLanes().length > 0,
  };
}

interface Play {
  run: FlowRunAggregate;
  fork: Fork;
  turn: number;
}

function variantSeq({ run, fork }: Play, item: number): number {
  const play = run.steps.findLast(
    (step) => step.stepId === "tries" && step.parentSeq === null,
  );
  const items = run.steps.filter((step) => step.parentSeq === play?.seq);
  return (fork.own ? items[item] : items.at(-1))?.seq ?? -1;
}

function sessionSeq(play: Play, item: number): number | null {
  const seq = variantSeq(play, item);
  return play.run.stepAt(seq)?.sessionId === null ? null : seq;
}

function answers({ run, turn }: Play) {
  return {
    seq: run.variantRequest()?.seq ?? run.currentStep()?.seq ?? 0,
    nextSessionId: `s-${String(turn)}`,
    laneSessionIds: LABELS.map((label) => `s-${String(turn)}-${label}`),
    at: AT,
  };
}

const DRIVE: Handlers<Action, Play, void> = {
  ready: (play, { failing }) => {
    play.run.variantsReady({
      ...answers(play),
      outcome: play.fork.own
        ? {
            kind: "lanes",
            commit: "c0",
            failed: failing.map((index) => ({ index, reason: "No place." })),
          }
        : { kind: "start", commit: "c0" },
    });
  },
  "not ready": (play) => {
    play.run.variantsReady({
      ...answers(play),
      outcome: { kind: "failed", reason: "No worktree." },
    });
  },
  "script ends": (play, { item, ok, out }) => {
    const seq = variantSeq(play, item);
    if (play.fork.skill) return;
    play.run.scriptEnded({
      ...answers(play),
      seq,
      status: ok ? "success" : "failed",
      outputs: play.fork.needs && out ? { [FORK_OUTPUT]: "it" } : {},
    });
  },
  output: (play, { item }) => {
    const { run, fork } = play;
    const seq = variantSeq(play, item);
    const row = run.stepAt(seq);
    if (row === null || !fork.needs) return;
    const output = { key: FORK_OUTPUT, value: "it" };
    if (row.isHeld()) run.entered({ ...answers(play), seq, output });
    else if (row.sessionId !== null && row.endedAt === null) {
      run.recordOutput({ seq, output, at: AT });
    }
  },
  "reply ends": (play, { item }) => {
    const seq = sessionSeq(play, item);
    if (seq !== null) play.run.replyEnded({ seq, marker: false, at: AT });
  },
  "next step": (play, { item }) => {
    const seq = sessionSeq(play, item);
    if (seq !== null) play.run.advance({ ...answers(play), fromSeq: seq });
  },
  prompt: (play, { item }) => {
    const seq = sessionSeq(play, item);
    if (seq !== null) play.run.workStarted({ seq, at: AT });
  },
  "not started": (play, { item }) => {
    play.run.startFailed({
      seq: variantSeq(play, item),
      reason: "No session.",
      at: AT,
    });
  },
  "session not created": (play, { item }) => {
    const seq = sessionSeq(play, item);
    if (seq !== null) play.run.sessionNotCreated(seq, AT);
  },
  budget: (play, { item }) => {
    play.run.budgetReached({ ...answers(play), seq: variantSeq(play, item) });
  },
  "set aside": (play, { ok }) => {
    if (play.run.variantRequest() === null) return;
    play.run.variantSetAside({
      ...answers(play),
      outcome: ok
        ? { kind: "set-aside" }
        : { kind: "failed", reason: "No snapshot." },
    });
  },
  answered: (play, { item }) => {
    play.run.answered({
      ...answers(play),
      answer: LABELS[item] ?? "",
      fields: {},
      answerer: PERSON,
    });
  },
  kept: (play, { ok }) => {
    play.run.variantKept({
      ...answers(play),
      outcome: ok ? { kind: "kept" } : { kind: "conflict", paths: ["app.ts"] },
    });
  },
  "ship ends": (play, { ok }) => {
    const { run } = play;
    if (run.currentPlay()?.stepId !== "ship") return;
    run.scriptEnded({
      ...answers(play),
      status: ok ? "success" : "failed",
      outputs: {},
    });
  },
  retry: (play, { item }) => {
    const { run, fork } = play;
    const current = run.currentPlay()?.seq ?? 0;
    const hasLanes = run.steps.some((step) => step.parentSeq === current);
    const seq =
      fork.own && hasLanes
        ? item === null
          ? current
          : variantSeq(play, item)
        : (run.currentStep()?.seq ?? 0);
    const kind = run.path().snapshotStep(seq)?.kind;
    const input = answers(play);
    try {
      run.rerun({
        ...input,
        seq,
        sessionId: kind === "skill" ? input.nextSessionId : null,
      });
    } catch (error) {
      nullWhenEndedWell(error);
    }
  },
  skip: (play, { item }) => {
    const { run, fork } = play;
    const asked = fork.own ? run.currentPlay() : run.currentStep();
    run.skip({
      ...answers(play),
      seq:
        fork.own && item !== null ? variantSeq(play, item) : (asked?.seq ?? 0),
    });
  },
  stop: ({ run }) => {
    run.cancel(AT);
  },
  pause: ({ run }) => {
    run.pause(AT);
  },
  resume: (play) => {
    play.run.resume(answers(play));
  },
  restart: (play, { index }) => {
    play.run.restart({ ...answers(play), index, args: null });
  },
  "app starts again": ({ run }) => {
    if (run.variantRequest() === null) run.interrupt(AT);
  },
};

function driverWith(heard: (action: Action) => Action | null): Driver<History> {
  return ({ fork, actions }, observe) => {
    const run = launchedFork(stepsOf(fork), "s-first");
    observe("launched", shownRun(run));
    for (const [turn, action] of actions.entries()) {
      const asked = heard(action);
      if (asked !== null) {
        dispatch(DRIVE, { subject: { run, fork, turn }, action: asked });
      }
      observe(checkpointOf(action, fork), shownRun(run));
    }
  };
}

const EVERY: Readonly<Record<string, Action>> = {
  ready: { kind: "ready", failing: [] },
  "ready but the first lane": { kind: "ready", failing: [0] },
  "ready but the second lane": { kind: "ready", failing: [1] },
  "ready but no lane": { kind: "ready", failing: [0, 1] },
  "not ready": { kind: "not ready" },
  "the first script ends well": {
    kind: "script ends",
    item: 0,
    ok: true,
    out: true,
  },
  "the second script ends well": {
    kind: "script ends",
    item: 1,
    ok: true,
    out: true,
  },
  "the first script records nothing": {
    kind: "script ends",
    item: 0,
    ok: true,
    out: false,
  },
  "the first script fails": {
    kind: "script ends",
    item: 0,
    ok: false,
    out: false,
  },
  "the second script fails": {
    kind: "script ends",
    item: 1,
    ok: false,
    out: false,
  },
  "output of the first": { kind: "output", item: 0 },
  "output of the second": { kind: "output", item: 1 },
  "the first reply ends": { kind: "reply ends", item: 0 },
  "the second reply ends": { kind: "reply ends", item: 1 },
  "next step of the first": { kind: "next step", item: 0 },
  "next step of the second": { kind: "next step", item: 1 },
  "prompt in the first": { kind: "prompt", item: 0 },
  "prompt in the second": { kind: "prompt", item: 1 },
  "the first cannot start": { kind: "not started", item: 0 },
  "the second cannot start": { kind: "not started", item: 1 },
  "no session for the first": { kind: "session not created", item: 0 },
  "no session for the second": { kind: "session not created", item: 1 },
  "budget of the first": { kind: "budget", item: 0 },
  "budget of the second": { kind: "budget", item: 1 },
  "set aside": { kind: "set aside", ok: true },
  "not set aside": { kind: "set aside", ok: false },
  "first answered": { kind: "answered", item: 0 },
  "second answered": { kind: "answered", item: 1 },
  kept: { kind: "kept", ok: true },
  "not kept": { kind: "kept", ok: false },
  "ship ends well": { kind: "ship ends", ok: true },
  "ship fails": { kind: "ship ends", ok: false },
  retry: { kind: "retry", item: null },
  "retry the first": { kind: "retry", item: 0 },
  "retry the second": { kind: "retry", item: 1 },
  skip: { kind: "skip", item: null },
  "skip the first": { kind: "skip", item: 0 },
  "skip the second": { kind: "skip", item: 1 },
  stop: { kind: "stop" },
  pause: { kind: "pause" },
  resume: { kind: "resume" },
  "restart from the variants": { kind: "restart", index: 0 },
  "restart from the choice": { kind: "restart", index: 1 },
  "the app starts again": { kind: "app starts again" },
};

function actionsOf(...names: string[]): Action[] {
  return names.map((name) => {
    const action = EVERY[name];
    if (action === undefined) throw new Error(`No action is called ${name}`);
    return action;
  });
}

const LANES: Fork = { own: true, skill: false, needs: false, list: "two" };
const SESSION_LANES: Fork = {
  own: true,
  skill: true,
  needs: true,
  list: "two",
};
const VARIANTS: Fork = { own: false, skill: false, needs: true, list: "two" };
const SESSION_VARIANTS: Fork = {
  own: false,
  skill: true,
  needs: false,
  list: "two",
};

const ORACLE: Oracle<History> = {
  name: "variants of a flow run",
  owns: [
    "packages/core/src/modules/flow/domain/flow-run/flow-run.aggregate.ts",
    "packages/core/src/modules/flow/domain/flow-run/step-runs/step-runs.entity.ts",
    "packages/core/src/modules/flow/domain/flow-run/variant-phase/variant-phase.vo.ts",
  ],
  laws: LAWS,
  limits: LIMITS,
  checkpoints: {
    launched: "variants-wait-for-their-start",
    ready: "variants-wait-for-their-start",
    "not ready": "variants-wait-for-their-start",
    "a step that cannot fork again": "a-step-that-cannot-fork-says-why",
    "script ends": "a-command-reaches-one-variant",
    "reply ends": "a-command-reaches-one-variant",
    "next step": "a-command-reaches-one-variant",
    prompt: "a-command-reaches-one-variant",
    "not started": "a-start-that-failed-fails-its-variant",
    "session not created": "a-session-not-created-stops-its-variant",
    output: "a-variant-without-its-output-is-held",
    budget: "a-budget-ends-its-variant-alone",
    "set aside": "set-aside-before-anything-else",
    answered: "the-answer-is-kept-before-the-next-step",
    kept: "the-answer-is-kept-before-the-next-step",
    "ship ends": "the-answer-is-kept-before-the-next-step",
    retry: "a-retry-plays-what-did-not-end-well",
    skip: "a-skip-passes-one-variant-or-the-step",
    stop: "a-stop-cancels-every-unfinished-variant",
    pause: "a-pause-holds-the-step-after",
    resume: "a-pause-holds-the-step-after",
    restart: "a-restart-plays-a-new-round",
    "app starts again": "the-app-interrupts-only-what-ran",
  },
  histories: fc.record({
    fork: fc.record({
      own: fc.boolean(),
      skill: fc.boolean(),
      needs: fc.boolean(),
      list: fc.constantFrom("two", "two", "two", "too many", "one name twice"),
    }),
    actions: fc.array(
      fc.oneof(
        {
          weight: 3,
          arbitrary: fc.constantFrom(
            ...actionsOf(
              "ready",
              "set aside",
              "the first script ends well",
              "the second script ends well",
              "next step of the first",
              "next step of the second",
            ),
          ),
        },
        {
          weight: 2,
          arbitrary: fc.constantFrom(...Object.values(EVERY)),
        },
      ),
      { maxLength: 30 },
    ),
  }),
  constructed: {
    "too many lanes, asked again": {
      fork: { ...LANES, list: "too many" },
      actions: actionsOf("retry", "ready", "restart from the variants", "skip"),
    },
    "the session of the second variant is never created": {
      fork: SESSION_VARIANTS,
      actions: actionsOf(
        "ready",
        "next step of the first",
        "set aside",
        "no session for the second",
        "retry",
        "next step of the second",
        "set aside",
      ),
    },
    "the session of a lane is never created": {
      fork: SESSION_LANES,
      actions: actionsOf(
        "ready",
        "no session for the first",
        "output of the second",
        "next step of the second",
        "retry",
      ),
    },
    "two lanes to the end": {
      fork: LANES,
      actions: actionsOf(
        "ready",
        "the second script ends well",
        "the first script ends well",
        "set aside",
        "first answered",
        "not kept",
        "retry",
        "kept",
        "ship ends well",
      ),
    },
    "a lane without its output, a lane cut off": {
      fork: SESSION_LANES,
      actions: actionsOf(
        "ready",
        "next step of the first",
        "the app starts again",
        "retry",
        "output of the first",
        "output of the second",
        "next step of the second",
        "set aside",
        "stop",
      ),
    },
    "a budget, then a pause and a skip": {
      fork: SESSION_VARIANTS,
      actions: actionsOf(
        "ready",
        "budget of the first",
        "set aside",
        "pause",
        "next step of the first",
        "the app starts again",
        "not set aside",
        "skip",
        "resume",
        "skip",
        "restart from the variants",
      ),
    },
    "a pause between the variants and the choice": {
      fork: SESSION_VARIANTS,
      actions: actionsOf(
        "pause",
        "ready",
        "next step of the first",
        "set aside",
        "next step of the first",
        "set aside",
        "prompt in the first",
        "resume",
      ),
    },
    "a variant that failed cannot be picked, the other one can": {
      fork: LANES,
      actions: actionsOf(
        "ready",
        "the first script fails",
        "the second script ends well",
        "set aside",
        "first answered",
        "second answered",
        "kept",
      ),
    },
    "variants that all fail, played again": {
      fork: VARIANTS,
      actions: actionsOf(
        "ready",
        "the first script fails",
        "set aside",
        "the second script fails",
        "set aside",
        "retry",
        "ready",
        "the first script fails",
        "set aside",
        "the second script fails",
        "set aside",
        "skip",
      ),
    },
    "variants all skipped, one by one": {
      fork: VARIANTS,
      actions: actionsOf(
        "ready",
        "the app starts again",
        "skip",
        "set aside",
        "the app starts again",
        "skip",
        "set aside",
      ),
    },
    "a variant skipped during a pause waits for Resume": {
      fork: VARIANTS,
      actions: actionsOf(
        "ready",
        "pause",
        "the app starts again",
        "skip",
        "resume",
        "set aside",
        "the second script ends well",
        "set aside",
        "second answered",
      ),
    },
    "a lane skipped, and no skip on the one that ended": {
      fork: LANES,
      actions: actionsOf(
        "ready",
        "the first script ends well",
        "the app starts again",
        "skip the first",
        "skip the second",
        "set aside",
        "second answered",
        "first answered",
      ),
    },
    "a choice kept on a paused run, not kept again": {
      fork: SESSION_VARIANTS,
      actions: actionsOf(
        "ready",
        "next step of the first",
        "set aside",
        "next step of the second",
        "set aside",
        "pause",
        "first answered",
        "kept",
        "retry",
        "resume",
      ),
    },
    "a lane with no worktree, then work not set aside": {
      fork: LANES,
      actions: actionsOf(
        "ready but the first lane",
        "the second script ends well",
        "set aside",
        "retry",
        "the first cannot start",
        "set aside",
        "retry",
        "the first script ends well",
        "not set aside",
        "retry",
        "set aside",
      ),
    },
  },
  model: (history) => simulate(history).observations,
  driver: driverWith((action) => action),
  reach: {
    states: [
      "a lane with no worktree",
      "a lane ended before the others",
      "a variant held",
      "a budget reached",
      "the next variant",
      "stopped on the variants",
      "lanes played again",
      "a variant not started",
      "set aside again",
      "retried",
      "refused after a step that ended well",
      "skipped",
      "one variant skipped",
      "no skip on a variant that ended",
      "goes on after a skip",
      "a skip that waits for Resume",
      "every variant skipped",
      "every variant left the choice",
      "every variant played again",
      "went on without a variant",
      "a variant that cannot be picked",
      "stopped for the skipped variants",
      "held by the pause",
      "a winner in conflict",
      "no session",
      "no session after a variant set aside",
      "a step that cannot fork",
      "a step that still cannot fork",
      "stopped by the user",
      "restarted",
      "git work asked again",
      "interrupted",
      "played to the end",
    ],
    classify: (history) => simulate(history).world.states,
  },
  calibrations: [
    {
      name: "a lane that ends takes the others with it",
      laws: ["a-command-reaches-one-variant"],
      driver: driverWith((action) =>
        action.kind === "script ends" ? { ...action, item: 0 } : action,
      ),
    },
    {
      name: "work that is always set aside",
      laws: ["set-aside-before-anything-else"],
      driver: driverWith((action) =>
        action.kind === "set aside" ? { ...action, ok: true } : action,
      ),
    },
    {
      name: "an app that starts again and interrupts nothing",
      laws: ["the-app-interrupts-only-what-ran"],
      driver: driverWith((action) =>
        action.kind === "app starts again" ? null : action,
      ),
    },
    {
      name: "a pause nobody hears",
      laws: ["a-pause-holds-the-step-after"],
      driver: driverWith((action) => (action.kind === "pause" ? null : action)),
    },
  ],
};

oracleSuite(ORACLE, { runs: 2000 });

exhaustiveSuite<History, Fork, Action>(ORACLE, {
  starts: {
    "lanes of a script": LANES,
    "lanes of a skill with an output": SESSION_LANES,
    "variants of a script with an output": VARIANTS,
    "variants of a skill": SESSION_VARIANTS,
    "too many lanes": { ...LANES, list: "too many" },
    "two variants of one name": { ...SESSION_VARIANTS, list: "one name twice" },
  },
  actions: EVERY,
  history: ({ start, actions }) => ({ fork: start, actions }),
  admissible: null,
  state: {
    model: (history) => {
      const { states: _states, ...world } = simulate(history).world;
      return world;
    },
    observed: (trace) => trace.at(-1)?.value ?? null,
  },
});
