import type { FlowRunAggregate } from "@repo/core/modules/flow/domain/flow-run/flow-run.aggregate";
import { FlowStepInConflictException } from "@repo/core/modules/flow/domain/flow-run/flow-run.exceptions";
import type { VariantRequest } from "@repo/core/modules/flow/domain/flow-run/flow-run.types";
import type { StepRunEntity } from "@repo/core/modules/flow/domain/flow-run/step-run/step-run.entity";
import type { SnapshotStep } from "@repo/core/modules/flow/domain/flow/flow.types";
import type {
  LaneConflict,
  LaneMergeOutcome,
  MergeReport,
} from "@repo/core/modules/flow/domain/flow/merge.types";
import { nullWhenEndedWell } from "@repo/core/test-utils/ended-well-refusal";
import {
  forkMerge,
  forkScript,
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

interface Left {
  text: boolean;
  files: readonly string[];
}

type Git =
  | { says: "clean" }
  | { says: "conflict"; item: number; left: Left }
  | { says: "markers" }
  | { says: "failure" }
  | { says: "failure while it wrote"; item: number };

type Action =
  | { kind: "git"; git: Git }
  | { kind: "reply ends" }
  | { kind: "reply fails" }
  | { kind: "next step" }
  | { kind: "prompt" }
  | { kind: "choose"; item: number; file: string }
  | { kind: "leave out"; item: number }
  | { kind: "not started" }
  | { kind: "session not created" }
  | { kind: "ship ends"; ok: boolean }
  | { kind: "retry" }
  | { kind: "skip" }
  | { kind: "stop" }
  | { kind: "pause" }
  | { kind: "resume" }
  | { kind: "restart" }
  | { kind: "app starts again" };

interface History {
  always: boolean;
  actions: readonly Action[];
}

interface Row {
  seq: number;
  step: string;
  parent: number | null;
  round: number;
  status: string;
  ended: boolean;
  session: boolean;
  explained: boolean;
  target: number | "review" | null;
  held: string | null;
  report: string[] | null;
}

type Work = "merging" | "checking" | "leaving" | null;

interface World {
  always: boolean;
  rows: Row[];
  status: string;
  paused: boolean;
  work: Work;
  marked: number | null;
  left: Left;
  refused: boolean;
  states: string[];
}

const LABELS = ["a", "b"];
const TEXT: Left = { text: true, files: [] };
const AT = new Date("2026-12-01T10:05:00.000Z");

const LAWS: Law[] = [
  {
    id: "git-merges-the-lanes-in-file-order",
    statement:
      "a merge step asks git to merge every lane, goes to the next step once each is merged or left out, opens a resolve session on the first lane in conflict, and fails with the reason when git fails; once the run is over, an answer that comes late starts nothing, and is kept only when it says a conflict was written in the task's files",
    authority:
      'ADR-0226: "git checks each one against the task and the lanes merged before it, and merges them in file order, with no agent", "A lane in conflict goes to a resolve session", "Stop leaves a conflict in the files, and the task says so"; ADR-0216: "A failed step stops its run"',
  },
  {
    id: "the-files-are-checked-at-each-reply",
    statement:
      "each end of the reply of a resolve session, or its Next step, asks git to check the files; once no marker is left the next lanes merge, and markers that stay hold the step",
    authority:
      'ADR-0226: "At each end of its reply the files are checked for markers again, and once none is left the next lanes merge. When markers stay, or the session stops on an error, the step is held"',
  },
  {
    id: "a-person-finishes-or-leaves-the-lane-out",
    statement:
      "a prompt in the session of a held lane plays it again, and only the lane in conflict the run waits on, held, failed or interrupted, can be left out, which merges the next ones without it, whatever is typed in its session after",
    authority:
      'ADR-0226: "Resolve in a session lets a person finish in that session, and Leave out puts the task\'s files back as they were before that lane and merges the next ones without it", "Leave out is offered whenever the run waits on a lane in conflict"',
  },
  {
    id: "a-person-chooses-what-git-cannot-mark",
    statement:
      "a file in conflict without a marker holds the step until a person chooses its version, with no session when no marker is there to resolve, whatever the agent answers; the last file chosen asks git to go on, and a choice of a file that does not wait changes nothing",
    authority:
      'ADR-0280: "A person always chooses the version, never the agent", "When no file holds a marker, no session opens", "Once every file is chosen, the merge goes on by itself", "A choice sent twice, or for a merge that no longer waits for it, is refused and writes nothing"',
  },
  {
    id: "no-unresolved-marker-is-left-by-a-skip",
    statement:
      "Skip is refused, and changes nothing, while the conflict of a lane is in the task's files and not checked clean or left out, a restart of the merge included",
    authority:
      'ADR-0226: "Skip is refused while the conflict of a lane is written in the task\'s files and not resolved"',
  },
  {
    id: "a-review-follows-the-merge-once",
    statement:
      "resolve: always opens one more session once every lane is merged or left out, clean or not, which ends the merge step when it ends",
    authority:
      'ADR-0226: "`resolve: always` opens one more session after the merge, clean or not, that reviews the diff from the start commit"',
  },
  {
    id: "a-retry-plays-the-same-step-run",
    statement:
      "Retry plays the resolve session the run waits on again, in the same row, on the same lane and in a new session; when git failed it asks git for the same work again, and it plays nothing for a lane already merged or left out, nor for a merge step that ended well before a pause",
    authority:
      'ADR-0216: "Retry reruns the same step run at the same round"; ADR-0224: "Retry starts the Keep again"; flow GLOSSARY "Rerun the step"',
  },
  {
    id: "a-session-not-created-leaves-its-lane",
    statement:
      "a resolve step the app left before its session was created is found interrupted with none, and the lanes resolved before it stay merged",
    authority:
      'ADR-0240: "Start-up still takes back a step the app left before its session was created, never one that failed"; ADR-0216: "Its run waits with Retry and Skip"; ADR-0226: "once none is left the next lanes merge"',
  },
  {
    id: "a-resolve-step-not-started-fails",
    statement:
      "a resolve step whose session cannot be created is kept failed with the reason and no session, and Retry gives it one",
    authority:
      'ADR-0240: "A next step whose session cannot be created is therefore kept, failed", "Retry starts that step, and not the one before it"',
  },
  {
    id: "skip-stop-and-pause-as-for-any-step",
    statement:
      "Skip ends a failed or interrupted merge with no conflict in the task's files and goes below, Stop cancels every step run not ended, a pause holds the step after the merge, and a restart merges in a new round",
    authority:
      'ADR-0216: "Skip ends the step run as skipped", "Stop cancels the unfinished step runs"; flow GLOSSARY "Paused": "its current step ends as it would, and no next step starts until it is resumed"',
  },
  {
    id: "the-app-interrupts-only-what-ran",
    statement:
      "after the app starts again, git work asked before is asked again, and a session found running is interrupted with its merge step",
    authority:
      'ADR-0216: "At start-up, a step found running with no process is Interrupted"; ADR-0224: the variant phase is read from the step runs, never stored',
  },
];

const LIMITS = [
  "Two script lanes, both ended well and set aside, joined by one merge step, then a script: the lanes themselves are in the oracle of the variants, and a lane left out from the start in the hand specs.",
  "What git writes in the files, the lane worktrees and the refs are the variant module's specs; git answers what the last request asks, or late when it asks nothing.",
  "Which version is chosen, a file edited while it waits and files git cannot tell apart are the hand specs of the aggregate and of the variant module.",
  "A prompt, Next step and the end of a reply are asked of a session that exists, a reply fails only while its session runs, and the reason shown for a failure is only told present.",
].join(" ");

function isOver({ status }: World): boolean {
  return status === "success" || status === "canceled";
}

function currentOf(world: World): Row {
  const row = world.rows.at(-1);
  if (row === undefined) throw new Error("the model has no step");
  return row;
}

function playOf(world: World): Row {
  const play = world.rows.findLast((row) => row.parent === null);
  if (play === undefined) throw new Error("the model plays no step");
  return play;
}

function agentOf(world: World): Row | null {
  const row = currentOf(world);
  return row.target === null ? null : row;
}

function talkingOf(world: World): Row | null {
  const child = agentOf(world);
  return child?.session === true ? child : null;
}

function added(world: World, row: Partial<Row> & { step: string }): Row {
  const made: Row = {
    seq: world.rows.length,
    parent: null,
    round: 0,
    status: "running",
    ended: false,
    session: false,
    explained: false,
    target: null,
    held: null,
    report: null,
    ...row,
  };
  world.rows.push(made);
  return made;
}

function ends(row: Row, status: string): void {
  row.status = status;
  row.ended = true;
}

function marks(world: World, status: string): void {
  for (const row of new Set([currentOf(world), playOf(world)])) {
    row.status = status;
    row.ended = false;
  }
  world.status = status;
}

function stopOf(world: World): string | null {
  const play = playOf(world);
  if (world.status !== "waiting" || !play.ended) return null;
  if (play.status === "failed") return "failed";
  return world.paused && play.step === "merge" ? "paused" : null;
}

function goesBelow(world: World): void {
  if (playOf(world).step === "ship") {
    world.status = "success";
    world.states.push("played to the end");
  } else if (world.paused) {
    world.status = "waiting";
    world.states.push("held by the pause");
  } else {
    added(world, { step: "ship", round: roundOf(world, "ship") });
    world.status = "running";
  }
}

function roundOf(world: World, step: string): number {
  return world.rows.filter((row) => row.parent === null && row.step === step)
    .length;
}

function entersMerge(world: World): void {
  added(world, { step: "merge", round: roundOf(world, "merge") });
  world.work = "merging";
  world.status = "running";
}

function opens(
  world: World,
  { target, session }: { target: number | "review"; session: boolean },
): void {
  const play = playOf(world);
  const { seq, round } = play;
  play.status = "running";
  added(world, { step: "merge", parent: seq, round, session, target });
  world.status = "running";
}

function gitFails(world: World, wroteOn: number | null): void {
  const play = playOf(world);
  const child = agentOf(world);
  if (world.work === "merging") {
    const known = play.report?.includes("conflict") === true;
    play.report =
      wroteOn === null
        ? known
          ? play.report
          : []
        : [...LABELS.slice(0, wroteOn).map(() => "merged"), "conflict"];
    world.marked = wroteOn ?? world.marked;
    world.left = wroteOn === null ? world.left : TEXT;
    if (wroteOn !== null) world.states.push("git failed while it wrote");
  }
  if (world.work === "checking" && child !== null) ends(child, "failed");
  play.held = "git";
  play.explained = true;
  ends(play, "failed");
  world.status = "waiting";
  world.states.push(`git failed while ${String(world.work)}`);
  world.work = null;
}

function hearsLate(world: World, git: Git): void {
  const wroteAConflict =
    git.says === "conflict" || git.says === "failure while it wrote";
  if (!isOver(world) || !wroteAConflict) return;
  const merge = world.rows.findLast(
    (row) => row.parent === null && row.step === "merge",
  );
  if (merge === undefined) throw new Error("the model merges nothing");
  merge.report = [...LABELS.slice(0, git.item).map(() => "merged"), "conflict"];
  merge.held = git.says === "conflict" ? null : "git";
  world.marked = git.item;
  world.states.push("a conflict written once the run is over");
}

function holds(world: World, reason: string): void {
  const child = currentOf(world);
  child.held = reason;
  ends(child, "waiting");
  const play = playOf(world);
  play.status = "waiting";
  play.ended = false;
  world.status = "waiting";
  world.work = null;
  world.states.push(`held by ${reason}`);
}

function lanesMerge(
  world: World,
  conflict: { item: number; left: Left } | null,
): void {
  const play = playOf(world);
  const child = agentOf(world);
  const decided = typeof child?.target === "number" ? child.target + 1 : 0;
  const before = (play.report ?? []).slice(0, Math.max(0, decided - 1));
  const own =
    child === null ? [] : [world.work === "leaving" ? "left-out" : "merged"];
  if (world.work === "checking" && child !== null) ends(child, "success");
  const stopsAt =
    conflict !== null && conflict.item >= decided ? conflict.item : null;
  const rest = LABELS.slice(decided, stopsAt ?? undefined).map(() => "merged");
  play.report = [
    ...before,
    ...own,
    ...rest,
    ...(stopsAt === null ? [] : ["conflict"]),
  ];
  world.work = null;
  world.marked = stopsAt;
  world.left = conflict?.left ?? TEXT;
  play.held = null;
  if (stopsAt !== null) {
    if (child !== null) world.states.push("a second lane in conflict");
    opens(world, { target: stopsAt, session: world.left.text });
    if (!world.left.text) holds(world, "choice");
    return;
  }
  const isReviewed = world.rows.some(
    (row) => row.parent === play.seq && row.target === "review",
  );
  if (world.always && !isReviewed) {
    world.states.push("reviewed");
    opens(world, { target: "review", session: true });
    return;
  }
  ends(play, "success");
  goesBelow(world);
}

function handsOver(world: World): void {
  const child = talkingOf(world);
  if (child === null || isOver(world)) return;
  if (child.target === "review") {
    if (playOf(world).ended) return;
    ends(child, "success");
    ends(playOf(world), "success");
    goesBelow(world);
    return;
  }
  asksCheck(world, child);
}

function asksCheck(world: World, child: Row): void {
  if (child.ended || child.status === "waiting") return;
  child.status = "waiting";
  world.status = "running";
  world.work = "checking";
}

function conflictOf(world: World): number | null {
  const play = playOf(world);
  const isMerging = play.step === "merge" && play.status !== "success";
  return isMerging && !isOver(world) ? world.marked : null;
}

function isLeavable(world: World): boolean {
  const child = agentOf(world);
  const isStill = world.status === "waiting" || world.status === "interrupted";
  return (
    child !== null &&
    isStill &&
    child.status !== "canceled" &&
    child.target === conflictOf(world)
  );
}

function waitsForAChoice(world: World): boolean {
  const child = agentOf(world);
  return child?.held === "choice" && child.status === "waiting";
}

function endsUnfinished(world: World): void {
  for (const row of new Set([currentOf(world), playOf(world)])) {
    if (!row.ended || row.status === "waiting") ends(row, "canceled");
  }
  world.work = null;
}

const PLAYED: Handlers<Action, World, void> = {
  git: (world, { git }) => {
    if (world.work === null) hearsLate(world, git);
    else if (git.says === "failure") gitFails(world, null);
    else if (git.says === "failure while it wrote") gitFails(world, git.item);
    else if (git.says === "markers") {
      if (world.work === "checking" && world.left.text) holds(world, "markers");
    } else if (world.work === "checking" && world.left.files.length > 0) {
      holds(world, "choice");
      world.states.push("the text resolved before the choice");
    } else lanesMerge(world, git.says === "conflict" ? git : null);
  },
  "reply ends": (world) => {
    const child = talkingOf(world);
    if (child === null || isOver(world) || stopOf(world) !== null) return;
    if (child.target !== "review") {
      asksCheck(world, child);
    } else if (child.status !== "waiting") {
      marks(world, "waiting");
    }
  },
  "reply fails": (world) => {
    const child = agentOf(world);
    if (child?.status === "running") holds(world, "agent");
  },
  "next step": handsOver,
  prompt: (world) => {
    const child = talkingOf(world);
    if (child === null || isOver(world)) return;
    const isDone = child.status === "success" || child.status === "canceled";
    if (child.target !== "review" && child.ended && isDone) return;
    if (child.status === "running") return;
    if (world.work === "checking") world.states.push("a prompt while checking");
    child.held = null;
    child.explained = false;
    const play = playOf(world);
    play.held = null;
    play.explained = false;
    world.work = null;
    marks(world, "running");
  },
  choose: (world, { item, file }) => {
    const child = agentOf(world);
    const { text, files } = world.left;
    const isWaiting = waitsForAChoice(world) && files.includes(file);
    if (!isWaiting || child?.target !== item) return;
    world.left = { text, files: files.filter((one) => one !== file) };
    if (world.left.files.length > 0) {
      world.states.push("a file chosen, another still waits");
      return;
    }
    child.held = null;
    child.ended = false;
    playOf(world).status = "running";
    world.status = "running";
    world.work = "checking";
    world.states.push("every file chosen");
  },
  "leave out": (world, { item }) => {
    const child = agentOf(world);
    if (child === null || child.target !== item || !isLeavable(world)) return;
    if (child.status !== "waiting") {
      world.states.push(`left out once ${child.status}`);
    }
    ends(child, "canceled");
    const play = playOf(world);
    play.status = "running";
    play.ended = false;
    play.held = null;
    play.explained = false;
    world.status = "running";
    world.work = "leaving";
    world.states.push("left out");
  },
  "not started": (world) => {
    const child = agentOf(world);
    if (child === null || child.ended || isOver(world)) return;
    child.session = false;
    child.explained = true;
    world.work = null;
    ends(child, "failed");
    ends(playOf(world), "failed");
    world.status = "waiting";
    world.states.push("a resolve step not started");
  },
  "session not created": (world) => {
    const child = agentOf(world);
    if (child?.status !== "running") return;
    child.session = false;
    marks(world, "interrupted");
    world.states.push("no session");
  },
  "ship ends": (world, { ok }) => {
    const play = playOf(world);
    if (play.step !== "ship" || play.status !== "running") return;
    ends(play, ok ? "success" : "failed");
    if (ok) goesBelow(world);
    else world.status = "waiting";
  },
  retry: (world) => {
    if (world.status !== "waiting" && world.status !== "interrupted") return;
    const child = agentOf(world);
    const play = playOf(world);
    if (child !== null && play.held !== null) {
      if (child.status !== "canceled") {
        child.status = "waiting";
        child.ended = false;
      }
      world.work = child.status === "canceled" ? "leaving" : "checking";
      play.held = null;
      play.explained = false;
      play.status = "running";
      play.ended = false;
      world.status = "running";
      world.states.push("git asked again");
      return;
    }
    if (child?.status === "success" || child?.status === "canceled") return;
    if (child?.held === "choice") return;
    if (stopOf(world) === "paused" && play.status === "success") return;
    marks(world, "running");
    if (child === null) {
      const known = play.report?.includes("conflict") === true;
      play.held = known ? play.held : null;
      play.explained = false;
      play.report = known ? play.report : null;
      world.work = play.step === "merge" ? "merging" : null;
    } else {
      child.held = null;
      child.explained = false;
      child.session = true;
      world.states.push("the agent again");
    }
  },
  skip: (world) => {
    if (conflictOf(world) !== null) {
      world.refused = true;
      world.states.push(`skip refused once ${world.status}`);
      return;
    }
    if (world.status !== "interrupted" && stopOf(world) !== "failed") return;
    for (const row of new Set([currentOf(world), playOf(world)])) {
      ends(row, "canceled");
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
    if (isWaiting) goesBelow(world);
  },
  restart: (world) => {
    if (world.status === "running") return;
    endsUnfinished(world);
    world.paused = false;
    world.states.push("restarted");
    entersMerge(world);
  },
  "app starts again": (world) => {
    if (world.work !== null) {
      world.states.push("git asked after a start");
      return;
    }
    if (world.status !== "running") return;
    marks(world, "interrupted");
    world.states.push("interrupted");
  },
};

function shownWorld(world: World): object {
  const child = agentOf(world);
  return {
    status: world.status,
    paused: world.paused,
    idle: false,
    stop: stopOf(world),
    refused: world.refused,
    waits: waitsForAChoice(world) ? world.left.files : [],
    conflict:
      conflictOf(world) === null
        ? null
        : { lane: conflictOf(world), leavable: isLeavable(world) },
    request:
      world.work === null
        ? null
        : {
            kind: world.work,
            lane: world.work === "merging" ? null : (child?.target ?? null),
          },
    rows: world.rows,
  };
}

function simulate({ always, actions }: History): {
  world: World;
  observations: Observation[];
} {
  const world: World = {
    always,
    rows: [],
    status: "running",
    paused: false,
    work: null,
    marked: null,
    left: TEXT,
    refused: false,
    states: [],
  };
  const parts = added(world, { step: "parts" });
  ends(parts, "success");
  for (const lane of LABELS.map(() => ({ step: "parts", parent: parts.seq }))) {
    ends(added(world, lane), "success");
  }
  entersMerge(world);
  const observations = [
    { checkpoint: "launched", value: structuredClone(shownWorld(world)) },
  ];
  for (const action of actions) {
    world.refused = false;
    dispatch(PLAYED, { subject: world, action });
    if (isOver(world)) world.paused = false;
    observations.push({
      checkpoint: action.kind,
      value: structuredClone(shownWorld(world)),
    });
  }
  return { world, observations };
}

function targetOf(step: StepRunEntity): number | "review" | null {
  const target = step.resolveTarget();
  if (target === null) return null;
  return target.kind === "review" ? "review" : LABELS.indexOf(target.lane);
}

function shownRow(step: StepRunEntity): Row {
  const target = targetOf(step);
  return {
    seq: step.seq,
    step: step.stepId,
    parent: step.parentSeq,
    round: step.round,
    status: step.status,
    ended: step.endedAt !== null,
    session: step.sessionId !== null,
    explained: step.failure !== null,
    target,
    held: step.merge?.failure ?? null,
    report:
      target === null && step.merge !== null
        ? step.merge.checked.map(({ outcome }) => outcome)
        : null,
  };
}

function requestOf(request: VariantRequest | null): object | null {
  if (request === null) return null;
  return request.kind === "checking"
    ? {
        kind: request.leaves ? "leaving" : "checking",
        lane: LABELS.indexOf(request.lane),
      }
    : { kind: request.kind, lane: null };
}

function shownRun({ run, refused }: Pick<Play, "run" | "refused">): object {
  const conflict = run.unresolvedConflict();
  const current = run.currentStep();
  return {
    refused,
    waits:
      current?.status === "waiting" && current.merge?.failure === "choice"
        ? (run
            .runs()
            .parentOf(current)
            ?.mergedLanes()
            ?.waitingForAChoice()
            .map(({ path }) => path) ?? [])
        : [],
    conflict:
      conflict === null
        ? null
        : {
            lane: LABELS.indexOf(conflict.lane),
            leavable: conflict.leavable,
          },
    status: run.status,
    paused: run.isPaused(),
    idle: runsForNothing(run),
    stop: run.path().stop()?.kind ?? null,
    request: requestOf(run.variantRequest()),
    rows: run.steps.map(shownRow),
  };
}

function conflictWith({ text, files }: Left): LaneConflict {
  const marked = text ? ["app.ts"] : [];
  return {
    paths: [...marked, ...files],
    hunks: marked.length,
    marked,
    unmarked: files.map((file) => ({
      path: file,
      paths: [file],
      names: [file],
      versions: { before: "deleted", lane: "changed" },
      from: null,
      edited: false,
      chosen: null,
    })),
  };
}

function checkedAgain(
  { report, lane }: Extract<VariantRequest, { kind: "checking" }>,
  isMarked: boolean,
): MergeReport | null {
  const last = report.checked.find((one) => one.lane === lane);
  if (last?.outcome !== "conflict") return null;
  const waits = last.unmarked.some(({ chosen }) => chosen === null);
  if (isMarked ? last.marked?.length === 0 : !waits) return null;
  return {
    ...report,
    checked: report.checked.map((one) =>
      one === last ? { ...last, hunks: isMarked ? 1 : 0 } : one,
    ),
  };
}

function decidedBy(request: VariantRequest | null): LaneMergeOutcome[] {
  if (request?.kind !== "checking") return [];
  const index = request.report.checked.findIndex(
    ({ lane }) => lane === request.lane,
  );
  return [
    ...request.report.checked.slice(0, index),
    {
      lane: request.lane,
      outcome: request.leaves ? "left-out" : "merged",
      conflict: conflictWith(TEXT),
    },
  ];
}

function reportOf(
  request: VariantRequest | null,
  git: Git,
): MergeReport | null {
  if (git.says === "failure") {
    return { checked: [], commit: null, failure: "git" };
  }
  if (git.says === "failure while it wrote") {
    return {
      checked: [
        ...LABELS.slice(0, git.item).map(
          (lane) => ({ lane, outcome: "merged", conflict: null }) as const,
        ),
        {
          lane: LABELS[git.item] ?? "",
          outcome: "conflict",
          before: "c1",
          ...conflictWith(TEXT),
        },
      ],
      commit: null,
      failure: "git",
    };
  }
  const checking =
    request?.kind === "checking" && !request.leaves ? request : null;
  if (git.says === "markers") {
    return checking === null ? null : checkedAgain(checking, true);
  }
  const waiting = checking === null ? null : checkedAgain(checking, false);
  if (waiting !== null) return waiting;
  const decided = decidedBy(request);
  const at = git.says === "conflict" ? git.item : LABELS.length;
  const stopsAt = at >= decided.length ? at : LABELS.length;
  const merged = LABELS.slice(decided.length, stopsAt).map(
    (lane) => ({ lane, outcome: "merged", conflict: null }) as const,
  );
  const conflict = LABELS.slice(stopsAt, stopsAt + 1).map(
    (lane) =>
      ({
        lane,
        outcome: "conflict",
        before: "c1",
        ...conflictWith(git.says === "conflict" ? git.left : TEXT),
      }) as const,
  );
  return {
    checked: [...decided, ...merged, ...conflict],
    commit: conflict.length > 0 ? null : "c9",
    failure: null,
  };
}

interface Play {
  run: FlowRunAggregate;
  turn: number;
  refused: boolean;
}

function agentSeq({ run }: Play): number | null {
  const current = run.currentStep();
  return current?.parentSeq === null ? null : (current?.seq ?? null);
}

function talkingSeq(play: Play): number | null {
  const seq = agentSeq(play);
  return seq === null || play.run.stepAt(seq)?.sessionId === null ? null : seq;
}

function mergeSeq({ run }: Play): number {
  return (
    run.steps.findLast(
      ({ stepId, parentSeq }) => stepId === "merge" && parentSeq === null,
    )?.seq ?? -1
  );
}

function nextOf({ turn }: Play) {
  return { nextSessionId: `s-${String(turn)}`, at: AT };
}

const DRIVE: Handlers<Action, Play, void> = {
  git: (play, { git }) => {
    const outcome = reportOf(play.run.variantRequest(), git);
    if (outcome === null) return;
    play.run.lanesMerged({ seq: mergeSeq(play), outcome, ...nextOf(play) });
  },
  "reply ends": (play) => {
    const seq = talkingSeq(play);
    if (seq !== null) play.run.replyEnded({ seq, marker: false, at: AT });
  },
  "reply fails": (play) => {
    const seq = agentSeq(play);
    if (seq !== null && play.run.stepAt(seq)?.isIn("running") === true) {
      play.run.resolveFailed({ seq, at: AT });
    }
  },
  "next step": (play) => {
    const seq = talkingSeq(play);
    if (seq !== null) play.run.advance({ fromSeq: seq, ...nextOf(play) });
  },
  prompt: (play) => {
    const seq = talkingSeq(play);
    if (seq !== null) play.run.workStarted({ seq, at: AT });
  },
  choose: (play, { item, file }) => {
    const choice = {
      seq: mergeSeq(play),
      lane: LABELS[item] ?? "",
      path: file,
      version: "lane" as const,
    };
    if (play.run.openChoiceAt(choice) === null) return;
    play.run.versionChosen({ ...choice, at: AT });
  },
  "leave out": (play, { item }) => {
    const lane = LABELS[item] ?? "";
    play.run.leaveLaneOut({ seq: mergeSeq(play), lane, at: AT });
  },
  "not started": (play) => {
    const seq = agentSeq(play);
    if (seq !== null) {
      play.run.startFailed({ seq, reason: "No session.", at: AT });
    }
  },
  "session not created": (play) => {
    const seq = agentSeq(play);
    if (seq !== null) play.run.sessionNotCreated(seq, AT);
  },
  "ship ends": (play, { ok }) => {
    const current = play.run.currentStep();
    if (current?.stepId !== "ship") return;
    play.run.scriptEnded({
      seq: current.seq,
      status: ok ? "success" : "failed",
      outputs: {},
      ...nextOf(play),
    });
  },
  retry: (play) => {
    const { run, turn } = play;
    const isAgent = agentSeq(play) !== null;
    try {
      run.rerun({
        seq: run.currentStep()?.seq ?? 0,
        sessionId: isAgent ? `s-${String(turn)}` : null,
        at: AT,
      });
    } catch (error) {
      nullWhenEndedWell(error);
    }
  },
  skip: (play) => {
    const seq = play.run.currentStep()?.seq ?? 0;
    try {
      play.run.skip({ seq, ...nextOf(play) });
    } catch (error) {
      if (!(error instanceof FlowStepInConflictException)) throw error;
      play.refused = true;
    }
  },
  stop: ({ run }) => {
    run.cancel(AT);
  },
  pause: ({ run }) => {
    run.pause(AT);
  },
  resume: (play) => {
    play.run.resume(nextOf(play));
  },
  restart: (play) => {
    play.run.restart({ index: 1, args: null, ...nextOf(play) });
  },
  "app starts again": ({ run }) => {
    if (run.variantRequest() === null) run.interrupt(AT);
  },
};

function stepsOf(always: boolean): SnapshotStep[] {
  return [
    forkStep(forkScript("parts"), {
      labels: LABELS,
      workspace: "own",
      needs: false,
    }),
    forkMerge("parts", always),
    forkScript("ship"),
  ];
}

function mergingRun(always: boolean): FlowRunAggregate {
  const run = launchedFork(stepsOf(always), null);
  const next = { nextSessionId: null, at: AT };
  run.variantsReady({
    seq: 0,
    outcome: { kind: "lanes", commit: "c0", failed: [] },
    ...next,
  });
  for (const seq of [1, 2]) {
    run.scriptEnded({ seq, status: "success", outputs: {}, ...next });
  }
  run.variantSetAside({ seq: 0, outcome: { kind: "set-aside" }, ...next });
  return run;
}

function driverWith(
  heard: (action: Action, run: FlowRunAggregate) => Action | null,
): Driver<History> {
  return ({ always, actions }, observe) => {
    const run = mergingRun(always);
    observe("launched", shownRun({ run, refused: false }));
    for (const [turn, action] of actions.entries()) {
      const played = heard(action, run);
      const play: Play = { run, turn, refused: false };
      if (played !== null) {
        dispatch(DRIVE, { subject: play, action: played });
      }
      observe(action.kind, shownRun(play));
    }
  };
}

const EVERY: Record<string, Action> = {
  clean: { kind: "git", git: { says: "clean" } },
  "the first conflicts": {
    kind: "git",
    git: { says: "conflict", item: 0, left: TEXT },
  },
  "the second conflicts": {
    kind: "git",
    git: { says: "conflict", item: 1, left: TEXT },
  },
  "the first conflicts on two files with no marker": {
    kind: "git",
    git: {
      says: "conflict",
      item: 0,
      left: { text: false, files: ["logo.svg", "icon.svg"] },
    },
  },
  "the second conflicts on text and a file with no marker": {
    kind: "git",
    git: {
      says: "conflict",
      item: 1,
      left: { text: true, files: ["logo.svg"] },
    },
  },
  "choose the logo of the first": {
    kind: "choose",
    item: 0,
    file: "logo.svg",
  },
  "choose the icon of the first": {
    kind: "choose",
    item: 0,
    file: "icon.svg",
  },
  "choose the logo of the second": {
    kind: "choose",
    item: 1,
    file: "logo.svg",
  },
  "markers stay": { kind: "git", git: { says: "markers" } },
  "git fails": { kind: "git", git: { says: "failure" } },
  "git fails while it writes the second": {
    kind: "git",
    git: { says: "failure while it wrote", item: 1 },
  },
  "reply ends": { kind: "reply ends" },
  "reply fails": { kind: "reply fails" },
  "next step": { kind: "next step" },
  prompt: { kind: "prompt" },
  "leave the first out": { kind: "leave out", item: 0 },
  "leave the second out": { kind: "leave out", item: 1 },
  "not started": { kind: "not started" },
  "session not created": { kind: "session not created" },
  "ship ends well": { kind: "ship ends", ok: true },
  "ship fails": { kind: "ship ends", ok: false },
  retry: { kind: "retry" },
  skip: { kind: "skip" },
  stop: { kind: "stop" },
  pause: { kind: "pause" },
  resume: { kind: "resume" },
  restart: { kind: "restart" },
  "the app starts again": { kind: "app starts again" },
};

function asked(...names: string[]): Action[] {
  return names.map((name) => {
    const action = EVERY[name];
    if (action === undefined) throw new Error(`No action is called ${name}`);
    return action;
  });
}

const ORACLE: Oracle<History> = {
  name: "merge step of a flow run",
  owns: [
    "packages/core/src/modules/flow/domain/flow-run/flow-run.aggregate.ts",
    "packages/core/src/modules/flow/domain/flow-run/step-run/step-run.entity.ts",
    "packages/core/src/modules/flow/domain/flow-run/variant-phase/variant-phase.vo.ts",
  ],
  laws: LAWS,
  limits: LIMITS,
  checkpoints: {
    launched: "git-merges-the-lanes-in-file-order",
    git: "git-merges-the-lanes-in-file-order",
    "reply ends": "the-files-are-checked-at-each-reply",
    "reply fails": "the-files-are-checked-at-each-reply",
    "next step": "a-review-follows-the-merge-once",
    prompt: "a-person-finishes-or-leaves-the-lane-out",
    choose: "a-person-chooses-what-git-cannot-mark",
    "leave out": "a-person-finishes-or-leaves-the-lane-out",
    "not started": "a-resolve-step-not-started-fails",
    "session not created": "a-session-not-created-leaves-its-lane",
    "ship ends": "git-merges-the-lanes-in-file-order",
    retry: "a-retry-plays-the-same-step-run",
    skip: "no-unresolved-marker-is-left-by-a-skip",
    stop: "skip-stop-and-pause-as-for-any-step",
    pause: "skip-stop-and-pause-as-for-any-step",
    resume: "skip-stop-and-pause-as-for-any-step",
    restart: "skip-stop-and-pause-as-for-any-step",
    "app starts again": "the-app-interrupts-only-what-ran",
  },
  histories: fc.record({
    always: fc.boolean(),
    actions: fc.array(
      fc.oneof(
        {
          weight: 3,
          arbitrary: fc.constantFrom(
            ...asked(
              "the first conflicts",
              "the second conflicts",
              "the first conflicts on two files with no marker",
              "the second conflicts on text and a file with no marker",
              "choose the logo of the first",
              "choose the icon of the first",
              "choose the logo of the second",
              "markers stay",
              "clean",
              "reply ends",
              "next step",
            ),
          ),
        },
        { weight: 2, arbitrary: fc.constantFrom(...Object.values(EVERY)) },
      ),
      { maxLength: 30 },
    ),
  }),
  constructed: {
    "two lanes in conflict, then the review": {
      always: true,
      actions: asked(
        "the first conflicts",
        "reply ends",
        "the second conflicts",
        "next step",
        "clean",
        "next step",
        "ship ends well",
      ),
    },
    "markers, a prompt during the check, then left out": {
      always: false,
      actions: asked(
        "the second conflicts",
        "reply ends",
        "prompt",
        "markers stay",
        "reply ends",
        "markers stay",
        "leave the second out",
        "prompt",
        "git fails",
        "retry",
        "pause",
        "clean",
        "retry",
        "resume",
      ),
    },
    "a skip refused in every state of a conflict, then a lane left out": {
      always: false,
      actions: asked(
        "the first conflicts",
        "skip",
        "not started",
        "skip",
        "retry",
        "reply ends",
        "skip",
        "git fails",
        "skip",
        "leave the first out",
        "skip",
        "git fails",
        "skip",
        "restart",
        "git fails",
        "skip",
        "retry",
        "git fails while it writes the second",
        "skip",
        "retry",
        "clean",
      ),
    },
    "a review skipped, and a merge git refused": {
      always: true,
      actions: asked(
        "git fails",
        "skip",
        "restart",
        "clean",
        "the app starts again",
        "skip",
      ),
    },
    "two files to choose, then a text the agent resolves before the choice": {
      always: true,
      actions: asked(
        "the first conflicts on two files with no marker",
        "retry",
        "skip",
        "prompt",
        "choose the logo of the second",
        "choose the logo of the first",
        "choose the logo of the first",
        "the app starts again",
        "choose the icon of the first",
        "markers stay",
        "git fails",
        "retry",
        "the second conflicts on text and a file with no marker",
        "choose the logo of the second",
        "reply ends",
        "markers stay",
        "choose the logo of the second",
        "prompt",
        "reply ends",
        "clean",
        "prompt",
        "reply ends",
        "clean",
        "choose the logo of the second",
        "clean",
        "next step",
        "ship ends well",
      ),
    },
    "a lane with a file to choose left out, then the run stopped on another": {
      always: false,
      actions: asked(
        "the first conflicts on two files with no marker",
        "choose the logo of the first",
        "leave the first out",
        "choose the icon of the first",
        "the second conflicts on text and a file with no marker",
        "reply ends",
        "clean",
        "stop",
        "choose the logo of the second",
      ),
    },
    "a conflict git wrote while the run was being stopped": {
      always: false,
      actions: asked(
        "stop",
        "clean",
        "git fails",
        "the second conflicts",
        "skip",
        "retry",
        "git fails while it writes the second",
        "restart",
        "clean",
      ),
    },
    "git fails, an agent cut off, a skip": {
      always: false,
      actions: asked(
        "git fails",
        "retry",
        "the app starts again",
        "the first conflicts",
        "session not created",
        "retry",
        "not started",
        "retry",
        "reply ends",
        "git fails",
        "retry",
        "the second conflicts",
        "the app starts again",
        "skip",
        "leave the second out",
        "git fails",
        "skip",
        "retry",
        "clean",
        "ship fails",
        "restart",
        "the first conflicts",
        "reply fails",
        "stop",
      ),
    },
  },
  model: (history) => simulate(history).observations,
  driver: driverWith((action) => action),
  reach: {
    states: [
      "git failed while merging",
      "git failed while checking",
      "git failed while leaving",
      "held by markers",
      "held by agent",
      "held by choice",
      "the text resolved before the choice",
      "a file chosen, another still waits",
      "every file chosen",
      "a second lane in conflict",
      "reviewed",
      "a prompt while checking",
      "left out",
      "left out once failed",
      "left out once interrupted",
      "skip refused once running",
      "skip refused once waiting",
      "skip refused once interrupted",
      "git failed while it wrote",
      "a conflict written once the run is over",
      "no session",
      "a resolve step not started",
      "git asked again",
      "the agent again",
      "skipped",
      "stopped by the user",
      "held by the pause",
      "restarted",
      "git asked after a start",
      "interrupted",
      "played to the end",
    ],
    classify: (history) => simulate(history).world.states,
  },
  calibrations: [
    {
      name: "a skip nobody refuses",
      laws: ["no-unresolved-marker-is-left-by-a-skip"],
      driver: driverWith((action) => (action.kind === "skip" ? null : action)),
    },
    {
      name: "a conflict written once the run is over nobody keeps",
      laws: ["git-merges-the-lanes-in-file-order"],
      driver: driverWith((action, run) =>
        action.kind === "git" && run.isOver() ? null : action,
      ),
    },
    {
      name: "a choice nobody hears",
      laws: ["a-person-chooses-what-git-cannot-mark"],
      driver: driverWith((action) =>
        action.kind === "choose" ? null : action,
      ),
    },
    {
      name: "a choice taken for another file",
      laws: ["a-person-chooses-what-git-cannot-mark"],
      driver: driverWith((action) =>
        action.kind === "choose" && action.item === 0
          ? {
              ...action,
              file: action.file === "logo.svg" ? "icon.svg" : "logo.svg",
            }
          : action,
      ),
    },
    {
      name: "a reply end nobody checks",
      laws: ["the-files-are-checked-at-each-reply"],
      driver: driverWith((action) =>
        action.kind === "reply ends" ? null : action,
      ),
    },
    {
      name: "a Leave out that leaves the other lane",
      laws: ["a-person-finishes-or-leaves-the-lane-out"],
      driver: driverWith((action) =>
        action.kind === "leave out"
          ? { ...action, item: 1 - action.item }
          : action,
      ),
    },
    {
      name: "a git that never fails",
      laws: ["git-merges-the-lanes-in-file-order"],
      driver: driverWith((action) =>
        action.kind === "git" && action.git.says === "failure"
          ? { kind: "git", git: { says: "clean" } }
          : action,
      ),
    },
    {
      name: "an app that starts again and interrupts nothing",
      laws: ["the-app-interrupts-only-what-ran"],
      driver: driverWith((action) =>
        action.kind === "app starts again" ? null : action,
      ),
    },
  ],
};

oracleSuite(ORACLE, { runs: 2000 });

exhaustiveSuite<History, boolean, Action>(ORACLE, {
  starts: { "a merge": false, "a merge and its review": true },
  actions: EVERY,
  history: ({ start, actions }) => ({ always: start, actions }),
  admissible: null,
  state: {
    model: (history) => {
      const { states: _states, ...world } = simulate(history).world;
      return world;
    },
    observed: (trace) => trace.at(-1)?.value ?? null,
  },
});
