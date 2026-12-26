import { mkdtemp, realpath, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import type { ArchiveStep } from "@repo/core/modules/archive/domain/archive-run/archive-run.aggregate";
import type {
  RestoreFailureCause,
  RestoreStep,
} from "@repo/core/modules/archive/domain/restore-run/restore-run.types";
import { ScriptService } from "@repo/core/modules/script/script.service";
import { SessionService } from "@repo/core/modules/session/session.service";
import { SyncService } from "@repo/core/modules/sync/sync.service";
import { TaskService } from "@repo/core/modules/task/task.service";
import { WorktreeService } from "@repo/core/modules/worktree/worktree.service";
import {
  type ArchiveBed,
  type ArchiveReopenedBed,
  bootArchives,
  reopenArchives,
} from "@repo/core/test-utils/archive-run-testing";
import { taskBedResetOf } from "@repo/core/test-utils/bed-reset";
import {
  dispatch,
  type Driver,
  type Handlers,
  type Law,
  type Observation,
  type Observe,
  type Oracle,
  oracleSuite,
} from "@repo/core/test-utils/oracle";
import { exhaustiveSuite } from "@repo/core/test-utils/oracle-exhaustive-suite";
import {
  fileDatabase,
  SCRIPT_TEST_WORKTREES,
  scriptTaskId,
  seedFlowRun,
} from "@repo/core/test-utils/script-testing";
import * as fc from "fast-check";
import { afterAll, expect, vi } from "vitest";

type HeldArchiveStep = "leaving" | ArchiveStep;
type HeldRestoreStep = "leaving" | "worktree" | "documents" | "launch";
type FailedArchiveStep = "sessions" | "documents" | "removal";
type FailedRestoreStep = "worktree" | "documents" | "launch";

type Action =
  | { kind: "write"; name: string }
  | { kind: "erase"; name: string }
  | { kind: "deleteFolder" }
  | { kind: "addLane" }
  | { kind: "commitDetached" }
  | { kind: "switchBranch" }
  | { kind: "archive"; fails: FailedArchiveStep | null }
  | { kind: "archiveCutAt"; step: HeldArchiveStep }
  | { kind: "archiveOvertakenAt"; step: ArchiveStep }
  | { kind: "restore"; fails: FailedRestoreStep | null }
  | { kind: "restoreBlockedOn"; name: string }
  | { kind: "archiveBlockedOn"; name: string }
  | { kind: "restoreTwice" }
  | { kind: "restoreCutAt"; step: HeldRestoreStep }
  | { kind: "restoreOvertakenAt"; step: FailedRestoreStep }
  | { kind: "restoreWorktree"; fails: FailedRestoreStep | null }
  | { kind: "reopen" };

type History = readonly Action[];

type Documents = Readonly<Record<string, string>>;

interface RunRow {
  step: ArchiveStep;
  failure: string | null;
}

interface RestoreRow {
  step: RestoreStep;
  cause: RestoreFailureCause | null;
}

interface State {
  archived: boolean;
  on: boolean;
  worktree: Documents | null;
  kept: Documents | null;
  archiveRun: RunRow | null;
  restoreRun: RestoreRow | null;
  lanes: number;
  registered: boolean;
  head: string;
  held: string[];
}

const TASK = scriptTaskId(1);
const RUN = "0190a3c2-7b1e-7c00-8000-0000000000a1";
const ROOT = "/code/platform";
const TITLE = "Fix the login";
const SLUG = "fix-the-login";
const WORKTREE = `${SCRIPT_TEST_WORKTREES}/${SLUG}`;
const TASK_FOLDER = `.verdikt/tasks/${SLUG}`;
const BRANCH = `ada/${SLUG}`;
const OTHER_BRANCH = "ada/another-way";
const DETACHED_REFS = `refs/verdikt/detached/${TASK}/`;
const PROMPT_FILE = "task.md";
const TEARDOWN_MS = 200;
const RUNS = 13;
const MAX_ACTIONS = 6;
const READ_CAP = 1000;
const KEPT_DOCUMENTS = "/fake/app-data/archived-documents";

const LAWS: Law[] = [
  {
    id: "no-document-is-lost",
    statement:
      "a document the user wrote and did not erase is, as they last wrote it, in the worktree or in the kept copy after every action, whatever could not be written",
    authority:
      'ADR-0088 "The task\'s documents are kept outside the worktree, whole or not at all"; ADR-0090 "keeps its branch and its documents"',
  },
  {
    id: "documents-outlive-the-worktree",
    statement:
      "a document that was in the worktree or in the kept copy when an archive or a restore began is still in one of them, unless a finished restore gave it back and the user erased it since; a file already there is never overwritten",
    authority:
      'ADR-0090 "keeps its branch and its documents"; ADR-0091 "`documents` puts the kept documents back without overwriting anything"; worktree GLOSSARY "Kept documents": "so that they outlive its removal and are put back in its recreated worktree"',
  },
  {
    id: "a-task-is-archived-or-restored",
    statement:
      "an archive takes the task off the list and off, whatever its cleanup meets; a restore puts it back, turned on only once its launch step passed",
    authority:
      'ADR-0090 "A failure writes its reason on the row and leaves the task archived"; ADR-0091 "A failure writes its cause on the row and leaves the task restored, never archived again"',
  },
  {
    id: "the-archive-run-says-what-is-left",
    statement:
      "the archive run is gone once the worktree is cleaned or the task restored, and holds the step and the reason a cleanup failed at otherwise",
    authority:
      'ADR-0090 "The row records each step it reaches", "should its sessions fail to turn off [...] the row stays with the failure `sessions`"; ADR-0091 "deletes the archive run that cleanup left when it failed"',
  },
  {
    id: "the-restore-run-says-what-failed",
    statement:
      "a restore run is gone once its restore is done or an archive stopped it, and holds the step and the cause a restore failed for otherwise",
    authority:
      'ADR-0091 "The row records each step it reaches and is deleted once the restore is done", "An archive of a task under restore stops the restore, deletes its run"',
  },
  {
    id: "an-archived-task-keeps-no-lane",
    statement:
      "once the cleanup of an archived task is done, git holds none of its lane worktrees and the host remembers none",
    authority:
      'ADR-0226 "Lane worktrees are removed, forced, at the join that ends their step, when the run is over, and when the task is archived", "the archive removes the lanes itself"',
  },
  {
    id: "an-archive-loses-no-commit",
    statement:
      "a task comes back on the branch or the detached commit its worktree was on; a detached commit has a ref of its own from its archive until its restore, and no longer",
    authority:
      'ADR-0090 "An archive never loses a commit"; issue 434 "Whatever `HEAD` points at when the task is archived is kept, and a restore brings the task back on it"',
  },
  {
    id: "a-stop-finishes-the-cleanup",
    statement:
      "at the next start the cleanup of an archived task ends, and the archive run of a task that never left the list is deleted",
    authority:
      'ADR-0090 "A stop resumes at the next start", "a row whose task is not archived is deleted"',
  },
  {
    id: "a-stop-replays-no-restore",
    statement:
      "at the next start a restore cut at the worktree or the documents is failed as interrupted, one cut later is forgotten, a failed one stays as it was",
    authority:
      'ADR-0091 "A stop is not resumed"; ADR-0193 "When Verdikt starts, every task left on is turned off"',
  },
];

const LIMITS =
  "One task, in solo, with no script of its own: the server's documents, launch waiting for an approval and two tasks sharing a repo stay with the hand-written specs. The disk and git are the fakes, whose contracts are checked against the real ones elsewhere.";

function start(): State {
  return {
    archived: false,
    on: true,
    worktree: { [PROMPT_FILE]: TITLE },
    kept: null,
    archiveRun: null,
    restoreRun: null,
    lanes: 0,
    registered: true,
    head: BRANCH,
    held: [],
  };
}

function isCutShort(run: RestoreRow | null): boolean {
  return run?.step === "worktree" || run?.step === "documents";
}

function leaveForArchive(state: State): void {
  if (putsBackToArchive(state)) {
    state.worktree = { ...state.kept, ...state.worktree };
  }
  state.restoreRun = null;
}

function archive(state: State): boolean {
  if (state.archived) {
    state.restoreRun = null;
    return false;
  }
  leaveForArchive(state);
  state.archived = true;
  state.on = false;
  return true;
}

function keep(state: State): void {
  if (state.worktree !== null && Object.keys(state.worktree).length > 0) {
    state.kept = state.worktree;
  }
}

function isDetached(head: string): boolean {
  return head !== BRANCH && head !== OTHER_BRANCH;
}

function bringBack(state: State): void {
  state.worktree = state.worktree ?? {};
  state.registered = true;
  state.held = [];
}

function clean(state: State): void {
  if (state.archiveRun?.step !== "removal") {
    keep(state);
  }
  if (state.registered && isDetached(state.head)) {
    state.held = [state.head];
  }
  state.registered = false;
  state.worktree = null;
  state.archiveRun = null;
  state.lanes = 0;
}

function putBack(state: State): void {
  state.worktree = {
    [PROMPT_FILE]: TITLE,
    ...state.kept,
    ...state.worktree,
  };
}

function isBlocked({ kept, worktree }: State, name: string): boolean {
  return kept !== null && name in kept && !(name in (worktree ?? {}));
}

function putBackAllBut(state: State, name: string): void {
  const others = Object.entries(state.kept ?? {}).filter(
    ([found]) => found !== name,
  );
  state.worktree = { ...Object.fromEntries(others), ...state.worktree };
}

function putsBackToArchive({ restoreRun, worktree }: State): boolean {
  return (
    worktree !== null &&
    isCutShort(restoreRun) &&
    (Object.keys(worktree).length > 0 || restoreRun?.step === "documents")
  );
}

function replay(state: State, fails: FailedRestoreStep | null): void {
  state.archived = false;
  state.archiveRun = null;
  state.restoreRun = null;
  if (fails === "worktree") {
    state.restoreRun = { step: "worktree", cause: "locked-by-other" };
    return;
  }
  bringBack(state);
  if (fails === "documents") {
    state.restoreRun = { step: "documents", cause: "unknown" };
    return;
  }
  putBack(state);
  if (fails === "launch") {
    state.restoreRun = { step: "launch", cause: "unknown" };
    return;
  }
  state.on = true;
}

function startsARestore(state: State): boolean {
  return state.archived || state.restoreRun !== null;
}

function bringsAWorktreeBack(state: State): boolean {
  return (
    !state.archived && (state.restoreRun !== null || state.worktree === null)
  );
}

function reopen(state: State): void {
  if (state.archived && state.archiveRun !== null) {
    clean(state);
  }
  state.archiveRun = null;
  state.on = false;
  const run = state.restoreRun;
  if (run?.cause !== null) {
    return;
  }
  state.restoreRun = isCutShort(run) ? { ...run, cause: "interrupted" } : null;
}

const MODEL: Handlers<Action, { state: State; index: number }, void> = {
  write: ({ state, index }, { name }) => {
    if (!state.archived && state.worktree !== null) {
      state.worktree = { ...state.worktree, [name]: `v${String(index)}` };
    }
  },
  erase: ({ state }, { name }) => {
    if (!state.archived && state.worktree !== null) {
      state.worktree = Object.fromEntries(
        Object.entries(state.worktree).filter(([found]) => found !== name),
      );
    }
  },
  deleteFolder: ({ state }) => {
    if (!state.archived) {
      state.worktree = null;
    }
  },
  addLane: ({ state }) => {
    if (!state.archived && state.worktree !== null) {
      state.lanes += 1;
    }
  },
  commitDetached: ({ state, index }) => {
    if (!state.archived && state.worktree !== null) {
      state.head = `c${String(index)}`;
    }
  },
  switchBranch: ({ state }) => {
    if (!state.archived && state.worktree !== null) {
      state.head = OTHER_BRANCH;
    }
  },
  archive: ({ state }, { fails }) => {
    if (!archive(state)) {
      return;
    }
    if (fails === null) {
      clean(state);
      return;
    }
    if (fails === "removal") {
      keep(state);
    }
    state.archiveRun =
      fails === "sessions"
        ? { step: "teardown", failure: "sessions" }
        : {
            step: fails,
            failure: fails === "documents" ? "documents" : "locked-by-other",
          };
  },
  archiveCutAt: ({ state }, { step }) => {
    if (step === "leaving" && !state.archived) {
      leaveForArchive(state);
    } else if (archive(state)) {
      if (step === "removal") {
        keep(state);
      }
      state.archiveRun = {
        step: step === "leaving" ? "teardown" : step,
        failure: null,
      };
    }
    reopen(state);
  },
  archiveOvertakenAt: ({ state }) => {
    if (archive(state)) {
      clean(state);
    }
    if (startsARestore(state)) {
      replay(state, null);
    }
  },
  restore: ({ state }, { fails }) => {
    if (startsARestore(state)) {
      replay(state, fails);
    }
  },
  restoreBlockedOn: ({ state }, { name }) => {
    if (!startsARestore(state)) {
      return;
    }
    if (!isBlocked(state, name)) {
      replay(state, null);
      return;
    }
    replay(state, "documents");
    putBackAllBut(state, name);
  },
  archiveBlockedOn: ({ state }, { name }) => {
    if (!state.archived && putsBackToArchive(state) && isBlocked(state, name)) {
      putBackAllBut(state, name);
    } else if (archive(state)) {
      clean(state);
    }
  },
  restoreTwice: ({ state }) => {
    if (startsARestore(state)) {
      replay(state, null);
    }
  },
  restoreCutAt: ({ state }, { step }) => {
    if (startsARestore(state)) {
      if (step === "leaving") {
        state.restoreRun = { step: "worktree", cause: null };
      } else {
        state.archived = false;
        state.archiveRun = null;
        state.restoreRun = { step, cause: null };
        if (step !== "worktree") {
          bringBack(state);
        }
        if (step === "launch") {
          putBack(state);
        }
      }
    }
    reopen(state);
  },
  restoreOvertakenAt: ({ state }, { step }) => {
    if (startsARestore(state)) {
      if (step === "worktree") {
        state.archived = false;
        state.archiveRun = null;
        bringBack(state);
        state.restoreRun = { step, cause: null };
      } else {
        replay(state, null);
      }
    }
    if (archive(state)) {
      clean(state);
    }
  },
  restoreWorktree: ({ state }, { fails }) => {
    if (bringsAWorktreeBack(state)) {
      state.on = false;
      replay(state, fails);
    }
  },
  reopen: ({ state }) => {
    reopen(state);
  },
};

const STOPS: ReadonlySet<Action["kind"]> = new Set([
  "archiveCutAt",
  "restoreCutAt",
  "reopen",
]);

function record(
  observe: Observe,
  { action, state, lost }: { action: Action; state: State; lost: string[] },
): void {
  const after = STOPS.has(action.kind) ? "stop" : "call";
  observe("lost", lost);
  observe("documents", { worktree: state.worktree, kept: state.kept });
  observe("task", { archived: state.archived, on: state.on });
  observe(`${after}:archive-run`, state.archiveRun);
  observe(`${after}:restore-run`, state.restoreRun);
  observe("commits", {
    head: state.worktree === null ? null : state.head,
    held: state.held,
  });
  observe(
    "lanes",
    state.archived && state.archiveRun === null ? state.lanes : null,
  );
}

function model(history: History): Observation[] {
  const trace: Observation[] = [];
  const state = start();
  for (const [index, action] of history.entries()) {
    dispatch(MODEL, { subject: { state, index }, action });
    record(
      (checkpoint, value) => {
        trace.push({ checkpoint, value: structuredClone(value) });
      },
      { action, state, lost: [] },
    );
  }
  return trace;
}

interface World {
  first: ArchiveBed;
  readonly bed: ArchiveBed | ArchiveReopenedBed;
  opened: (ArchiveBed | ArchiveReopenedBed)[];
  top: string;
  commits: Map<string, string>;
  sabotage: (bed: ArchiveBed | ArchiveReopenedBed) => void;
}

function services(world: World) {
  const { module } = world.bed;
  return {
    tasks: module.get(TaskService),
    sessions: module.get(SessionService),
    scripts: module.get(ScriptService),
    worktrees: module.get(WorktreeService),
    sync: module.get(SyncService),
  };
}

function optionsIn(top: string) {
  return {
    teardownMs: TEARDOWN_MS,
    dialect: fileDatabase(join(top, "app.db")),
  };
}

async function reopenApp(world: World): Promise<void> {
  const { bed, first, opened, top, sabotage } = world;
  await bed.module.close();
  const reopened = await reopenArchives(first, optionsIn(top));
  opened.push(reopened);
  sabotage(reopened);
  await reopened.archives.whenReady();
  await reopened.settled(1);
}

async function whileBlocked(
  { first: { disk } }: World,
  { name, work }: { name: string; work: () => Promise<void> },
): Promise<void> {
  const path = `${WORKTREE}/${TASK_FOLDER}/${name}`;
  if (disk.files.has(path)) {
    await work();
    return;
  }
  disk.lock(path);
  try {
    await work();
  } finally {
    disk.unlock(path);
  }
}

function had(
  before: ReadonlyMap<string, string>,
  { action, state, index }: { action: Action; state: State; index: number },
): Map<string, string> {
  const documents = new Map(before);
  if (action.kind === "write" && state.worktree?.[action.name] !== undefined) {
    if (state.worktree[action.name] === `v${String(index)}`) {
      documents.set(action.name, `v${String(index)}`);
    }
  }
  if (action.kind === "erase" && !state.archived && state.worktree !== null) {
    documents.delete(action.name);
  }
  if (action.kind === "deleteFolder" && !state.archived) {
    return new Map(
      [...documents].filter(([name, text]) => state.kept?.[name] === text),
    );
  }
  return documents;
}

function lostOf(
  documents: ReadonlyMap<string, string>,
  { worktree, kept }: State,
): string[] {
  return [...documents]
    .filter(
      ([name, text]) => worktree?.[name] !== text && kept?.[name] !== text,
    )
    .map(([name]) => name);
}

interface Hold {
  reached: Promise<undefined>;
  release: () => void;
  wait: <Result>(work: () => Promise<Result>) => Promise<Result>;
}

function gate(): Hold {
  const reached = Promise.withResolvers<undefined>();
  const opened = Promise.withResolvers<undefined>();
  return {
    reached: reached.promise,
    release: () => {
      opened.resolve(undefined);
    },
    wait: async (work) => {
      reached.resolve(undefined);
      await opened.promise;
      return work();
    },
  };
}

function holdArchive(world: World, step: HeldArchiveStep): Hold {
  const held = gate();
  const { tasks, scripts, worktrees } = services(world);
  const archiveTask = tasks.archive.bind(tasks);
  const teardownEnded = scripts.teardownEnded.bind(scripts);
  const keepDocuments = worktrees.keepDocuments.bind(worktrees);
  const remove = worktrees.remove.bind(worktrees);
  switch (step) {
    case "leaving":
      vi.spyOn(tasks, "archive").mockImplementationOnce((taskId, input) =>
        held.wait(() => archiveTask(taskId, input)),
      );
      break;
    case "teardown":
      vi.spyOn(scripts, "teardownEnded").mockImplementationOnce(
        (taskId, until) => held.wait(() => teardownEnded(taskId, until)),
      );
      break;
    case "documents":
      vi.spyOn(worktrees, "keepDocuments").mockImplementationOnce((input) =>
        held.wait(() => keepDocuments(input)),
      );
      break;
    case "removal":
      vi.spyOn(worktrees, "remove").mockImplementationOnce((input) =>
        held.wait(() => remove(input)),
      );
      break;
  }
  return held;
}

function holdRestore(world: World, step: HeldRestoreStep): Hold {
  const held = gate();
  const { tasks, sync, worktrees } = services(world);
  const restoreTask = tasks.restore.bind(tasks);
  const recreate = worktrees.recreate.bind(worktrees);
  const fetchDocuments = sync.putBackDocuments.bind(sync);
  const turnOn = tasks.turnOn.bind(tasks);
  switch (step) {
    case "leaving":
      vi.spyOn(tasks, "restore").mockImplementationOnce((taskId) =>
        held.wait(() => restoreTask(taskId)),
      );
      break;
    case "worktree":
      vi.spyOn(worktrees, "recreate").mockImplementationOnce((input) =>
        held.wait(() => recreate(input)),
      );
      break;
    case "documents":
      vi.spyOn(sync, "putBackDocuments").mockImplementationOnce((taskId) =>
        held.wait(() => fetchDocuments(taskId)),
      );
      break;
    case "launch":
      vi.spyOn(tasks, "turnOn").mockImplementationOnce((taskId) =>
        held.wait(() => turnOn(taskId)),
      );
      break;
  }
  return held;
}

function failArchive(world: World, step: FailedArchiveStep): void {
  const { sessions, worktrees } = services(world);
  switch (step) {
    case "sessions":
      vi.spyOn(sessions, "turnOffAll")
        .mockRejectedValueOnce(new Error("the sessions stay on"))
        .mockRejectedValueOnce(new Error("the sessions stay on"));
      break;
    case "documents":
      vi.spyOn(worktrees, "keepDocuments").mockResolvedValueOnce({
        kept: [],
        skipped: [{ path: TASK_FOLDER, reason: "unreadable" }],
      });
      break;
    case "removal":
      vi.spyOn(worktrees, "remove").mockResolvedValueOnce({
        git: "registered",
        disk: "present",
        stopped: "locked-by-other",
      });
      break;
  }
}

function failRestore(world: World, step: FailedRestoreStep | null): void {
  const { tasks, worktrees } = services(world);
  switch (step) {
    case "worktree":
      vi.spyOn(worktrees, "recreate").mockResolvedValueOnce({
        kind: "locked-by-other",
      });
      break;
    case "documents":
      vi.spyOn(worktrees, "putBackDocuments").mockRejectedValueOnce(
        new Error("the kept copy cannot be read"),
      );
      break;
    case "launch":
      vi.spyOn(tasks, "turnOn").mockRejectedValueOnce(
        new Error("the task cannot turn on"),
      );
      break;
    case null:
      break;
  }
}

async function readState(world: World): Promise<State> {
  const { bed } = world;
  const { tasks } = services(world);
  const folder = `${WORKTREE}/${TASK_FOLDER}/`;
  const present = (await world.first.disk.presence(WORKTREE)) === "present";
  const keptPaths = await world.first.disk.keptDocuments(TASK);
  const kept: Record<string, string> = {};
  for (const path of keptPaths ?? []) {
    const bytes = await world.first.disk.readKeptDocument({
      taskId: TASK,
      path,
      maxBytes: READ_CAP,
    });
    kept[path.slice(TASK_FOLDER.length + 1)] =
      bytes === null ? "" : new TextDecoder().decode(bytes);
  }
  const [archiveRun, restoreRun, archived, taskState, lanes] =
    await Promise.all([
      bed.runs.getById(TASK),
      bed.restoreRuns.getById(TASK),
      tasks.isArchived(TASK),
      tasks.stateOf(TASK),
      services(world).worktrees.lanesOfTask(TASK),
    ]);
  const others = world.first.git
    .worktreesOf(ROOT)
    .filter(({ path }) => path !== WORKTREE);
  const { git } = world.first;
  const entry = git.worktreesOf(ROOT).find(({ path }) => path === WORKTREE);
  const labelOf = (commit: string): string =>
    world.commits.get(commit) ?? commit;
  return {
    registered: entry !== undefined,
    head: entry?.branch ?? labelOf(git.headOf(WORKTREE) ?? ""),
    held: git
      .refsOf(ROOT)
      .filter((ref) => ref.startsWith(DETACHED_REFS))
      .map((ref) => labelOf(ref.slice(DETACHED_REFS.length))),
    archived,
    on: taskState === "on",
    worktree: present
      ? Object.fromEntries(
          [...world.first.disk.files]
            .filter(([path]) => path.startsWith(folder))
            .map(([path, content]) => [path.slice(folder.length), content]),
        )
      : null,
    kept: keptPaths === null ? null : kept,
    archiveRun:
      archiveRun === null
        ? null
        : { step: archiveRun.step, failure: archiveRun.failure },
    restoreRun:
      restoreRun === null
        ? null
        : { step: restoreRun.step, cause: restoreRun.failure?.cause ?? null },
    lanes: Math.max(lanes.length, others.length),
  };
}

async function canWrite(world: World): Promise<boolean> {
  return (
    !(await services(world).tasks.isArchived(TASK)) &&
    (await world.first.disk.presence(WORKTREE)) === "present"
  );
}

async function willRestore({ bed }: World): Promise<boolean> {
  return (
    (await bed.module.get(TaskService).isArchived(TASK)) ||
    (await bed.restoreRuns.getById(TASK)) !== null
  );
}

async function willArchive(world: World): Promise<boolean> {
  return !(await services(world).tasks.isArchived(TASK));
}

const ACT: Handlers<Action, { world: World; index: number }, Promise<void>> = {
  write: async ({ world, index }, { name }) => {
    if (await canWrite(world)) {
      world.first.disk.writeFile({
        path: `${WORKTREE}/${TASK_FOLDER}/${name}`,
        content: `v${String(index)}`,
      });
    }
  },
  erase: async ({ world }, { name }) => {
    if (await canWrite(world)) {
      world.first.disk.files.delete(`${WORKTREE}/${TASK_FOLDER}/${name}`);
    }
  },
  deleteFolder: async ({ world }) => {
    if (await canWrite(world)) {
      world.first.disk.dropFolder(WORKTREE);
      world.first.git.dropFolder(WORKTREE);
    }
  },
  addLane: async ({ world, index }) => {
    if (await canWrite(world)) {
      const [lane] = await services(world).worktrees.addLanes([
        {
          state: [],
          taskId: TASK,
          runId: RUN,
          seq: index,
          parentSeq: 0,
          name: `lane-${String(index)}`,
          commit: "HEAD",
        },
      ]);
      expect(lane?.failure).toBeNull();
    }
  },
  commitDetached: async ({ world, index }) => {
    if (await canWrite(world)) {
      const { git } = world.first;
      git.switchTo(WORKTREE, null);
      git.commitWorktree(WORKTREE);
      world.commits.set(git.headOf(WORKTREE) ?? "", `c${String(index)}`);
    }
  },
  switchBranch: async ({ world }) => {
    if (await canWrite(world)) {
      world.first.git.switchTo(WORKTREE, OTHER_BRANCH);
    }
  },
  archive: async ({ world }, { fails }) => {
    if (fails !== null && (await willArchive(world))) {
      failArchive(world, fails);
    }
    await world.bed.archive(1);
    await world.bed.settled(1);
  },
  archiveCutAt: async ({ world }, { step }) => {
    if (await willArchive(world)) {
      const { reached } = holdArchive(world, step);
      void world.bed.archive(1).catch(() => null);
      await reached;
    } else {
      await world.bed.archive(1);
    }
    await reopenApp(world);
  },
  archiveOvertakenAt: async ({ world }, { step }) => {
    const { bed } = world;
    if (await willArchive(world)) {
      const { reached, release } = holdArchive(world, step);
      await bed.archive(1);
      await reached;
      await bed.restore(1);
      release();
    } else {
      await bed.archive(1);
      await bed.restore(1);
    }
    await bed.restoreSettled(1);
  },
  restore: async ({ world }, { fails }) => {
    if (await willRestore(world)) {
      failRestore(world, fails);
    }
    await world.bed.restore(1);
    await world.bed.restoreSettled(1);
  },
  restoreBlockedOn: async ({ world }, { name }) => {
    await whileBlocked(world, {
      name,
      work: async () => {
        await world.bed.restore(1);
        await world.bed.restoreSettled(1);
      },
    });
  },
  archiveBlockedOn: async ({ world }, { name }) => {
    await whileBlocked(world, {
      name,
      work: async () => {
        await world.bed.archive(1).catch(() => null);
        await world.bed.settled(1);
      },
    });
  },
  restoreTwice: async ({ world: { bed } }) => {
    await Promise.all([bed.restore(1), bed.restore(1)]);
    await bed.restoreSettled(1);
  },
  restoreCutAt: async ({ world }, { step }) => {
    if (await willRestore(world)) {
      const { reached } = holdRestore(world, step);
      void world.bed.restore(1).catch(() => null);
      await reached;
    } else {
      await world.bed.restore(1);
    }
    await reopenApp(world);
  },
  restoreOvertakenAt: async ({ world }, { step }) => {
    const { bed } = world;
    if (await willRestore(world)) {
      const { reached, release } = holdRestore(world, step);
      await bed.restore(1);
      await reached;
      const archiving = bed.archive(1);
      release();
      await archiving;
    } else {
      await bed.restore(1);
      await bed.archive(1);
    }
    await bed.settled(1);
  },
  restoreWorktree: async ({ world }, { fails }) => {
    const { bed } = world;
    if (!(await willArchive(world))) {
      await expect(bed.restoreWorktree(1, "kept")).rejects.toThrow("archived");
      return;
    }
    if (
      (await willRestore(world)) ||
      (await bed.worktreePresence(1)).kind === "missing"
    ) {
      failRestore(world, fails);
    }
    await bed.restoreWorktree(1, "kept");
    await bed.restoreSettled(1);
  },
  reopen: async ({ world }) => {
    await reopenApp(world);
  },
};

function linkGitToTheDisk({ git, disk }: ArchiveBed): void {
  const add = git.addWorktree.bind(git);
  const addDetached = git.addDetachedWorktree.bind(git);
  const remove = git.removeWorktree.bind(git);
  vi.spyOn(git, "addWorktree").mockImplementation(async (input) => {
    const failure = await add(input);
    if (failure === null) {
      disk.makeFolder(input.path);
    }
    return failure;
  });
  vi.spyOn(git, "addDetachedWorktree").mockImplementation(async (input) => {
    const added = await addDetached(input);
    if (added) {
      disk.makeFolder(input.path);
    }
    return added;
  });
  vi.spyOn(git, "removeWorktree").mockImplementation(async (input) => {
    const removal = await remove(input);
    disk.dropFolder(input.path);
    return removal;
  });
}

interface Lent {
  first: ArchiveBed;
  top: string;
  giveBack: (world: World) => Promise<void>;
}

type Lend = (history: History) => Promise<Lent>;

async function writtenTask(bed: ArchiveBed): Promise<void> {
  await bed.createTask({ index: 1, title: TITLE });
  await seedFlowRun(bed.module, { runId: RUN, taskId: TASK });
  await vi.waitFor(async () => {
    await expect(
      bed.module.get(WorktreeService).placeOf(TASK),
    ).resolves.not.toBeNull();
    expect(
      bed.disk.files.get(`${WORKTREE}/${TASK_FOLDER}/${PROMPT_FILE}`),
    ).toBe(TITLE);
  });
}

function bedOfItsOwn(sabotage: World["sabotage"]): Lend {
  return async () => {
    const top = await realpath(await mkdtemp(join(tmpdir(), "verdikt-laws-")));
    const first = await bootArchives(optionsIn(top));
    linkGitToTheDisk(first);
    sabotage(first);
    return {
      first,
      top,
      giveBack: async (world) => {
        await world.bed.module.close();
        await rm(top, { recursive: true, force: true });
      },
    };
  };
}

function oneBedUntilAStop(sabotage: World["sabotage"]): Lend {
  const lendOwn = bedOfItsOwn(sabotage);
  let booting: Promise<Lent> | null = null;
  const boot = async (): Promise<Lent> => {
    const first = await bootArchives({ teardownMs: TEARDOWN_MS });
    linkGitToTheDisk(first);
    sabotage(first);
    const reset = await taskBedResetOf(first);
    return {
      first,
      top: "",
      giveBack: async () => {
        await reset();
        await first.git.deleteRefs({
          git: "",
          root: ROOT,
          prefix: DETACHED_REFS,
        });
        first.disk.dropFolder(KEPT_DOCUMENTS);
      },
    };
  };
  afterAll(async () => {
    await (await booting)?.first.module.close();
  });
  return (history) => {
    if (history.some(({ kind }) => STOPS.has(kind))) return lendOwn(history);
    booting ??= boot();
    return booting;
  };
}

function driverWith(
  sabotage: World["sabotage"],
  lending: (sabotage: World["sabotage"]) => Lend,
): Driver<History> {
  const lend = lending(sabotage);
  return async (history, observe) => {
    const { first, top, giveBack } = await lend(history);
    const opened: World["opened"] = [first];
    const world: World = {
      first,
      opened,
      top,
      commits: new Map(),
      sabotage,
      get bed() {
        return opened.at(-1) ?? first;
      },
    };
    try {
      await writtenTask(first);
      let documents = new Map<string, string>();
      for (const [index, action] of history.entries()) {
        await dispatch(ACT, { subject: { world, index }, action });
        const state = await readState(world);
        documents = had(documents, { action, state, index });
        record(observe, { action, state, lost: lostOf(documents, state) });
      }
    } finally {
      await giveBack(world);
    }
  };
}

function failsAt(action: Action): string | null {
  if ("step" in action) {
    return action.step;
  }
  return "fails" in action ? (action.fails ?? "none") : null;
}

function leftOn(head: string, archives: boolean): string[] {
  if (!archives) {
    return [];
  }
  if (isDetached(head)) {
    return ["archive-detached"];
  }
  return head === OTHER_BRANCH ? ["archive-switched"] : [];
}

function classify(history: History): string[] {
  const state = start();
  return history.flatMap((action, index) => {
    const cutShort = isCutShort(state.restoreRun);
    const wrote =
      state.worktree !== null && Object.keys(state.worktree).length > 0;
    const archives = !state.archived && action.kind.startsWith("archive");
    const restores =
      action.kind === "restoreWorktree"
        ? bringsAWorktreeBack(state)
        : action.kind.startsWith("restore") && startsARestore(state);
    const lanes = state.lanes;
    const { head } = state;
    dispatch(MODEL, { subject: { state, index }, action });
    if (action.kind === "restoreBlockedOn" && restores) {
      return state.restoreRun === null ? [] : ["restore-blocked"];
    }
    if (action.kind === "archiveBlockedOn" && archives) {
      return state.archived ? [] : ["archive-blocked"];
    }
    const at = failsAt(action);
    return [
      ...(archives || restores
        ? [at === null ? action.kind : `${action.kind}:${at}`]
        : []),
      ...(archives && cutShort && wrote ? ["archive-after-a-cut-restore"] : []),
      ...(lanes > state.lanes ? ["archive-with-lanes"] : []),
      ...leftOn(head, archives),
      ...(state.restoreRun === null ? [] : ["restore-run-left"]),
      ...(state.archiveRun === null ? [] : ["archive-run-left"]),
    ];
  });
}

const ARCHIVE_STEPS = ["teardown", "documents", "removal"] as const;
const RESTORE_STEPS = ["worktree", "documents", "launch"] as const;
const FAILED_ARCHIVE_STEPS = ["sessions", "documents", "removal"] as const;

const name = fc.constantFrom(
  "plan.md",
  "notes.md",
  "research/api.md",
  "variants/terse/plan.md",
);
const failedRestore = fc.option(fc.constantFrom(...RESTORE_STEPS), {
  nil: null,
});

const action: fc.Arbitrary<Action> = fc.oneof(
  { weight: 4, arbitrary: fc.record({ kind: fc.constant("write"), name }) },
  { weight: 1, arbitrary: fc.record({ kind: fc.constant("erase"), name }) },
  {
    weight: 1,
    arbitrary: fc.constant<Action>({ kind: "deleteFolder" }),
  },
  { weight: 2, arbitrary: fc.constant<Action>({ kind: "addLane" }) },
  {
    weight: 2,
    arbitrary: fc.constantFrom<Action>(
      { kind: "commitDetached" },
      { kind: "switchBranch" },
    ),
  },
  {
    weight: 4,
    arbitrary: fc.record({
      kind: fc.constant("archive"),
      fails: fc.option(fc.constantFrom(...FAILED_ARCHIVE_STEPS), { nil: null }),
    }),
  },
  {
    weight: 2,
    arbitrary: fc.record({
      kind: fc.constant("archiveCutAt"),
      step: fc.constantFrom("leaving", ...ARCHIVE_STEPS),
    }),
  },
  {
    weight: 2,
    arbitrary: fc.record({
      kind: fc.constant("archiveOvertakenAt"),
      step: fc.constantFrom(...ARCHIVE_STEPS),
    }),
  },
  {
    weight: 4,
    arbitrary: fc.record({
      kind: fc.constant("restore"),
      fails: failedRestore,
    }),
  },
  { weight: 1, arbitrary: fc.constant<Action>({ kind: "restoreTwice" }) },
  {
    weight: 3,
    arbitrary: fc.record({ kind: fc.constant("restoreBlockedOn"), name }),
  },
  {
    weight: 2,
    arbitrary: fc.record({ kind: fc.constant("archiveBlockedOn"), name }),
  },
  {
    weight: 3,
    arbitrary: fc.record({
      kind: fc.constant("restoreCutAt"),
      step: fc.constantFrom("leaving", ...RESTORE_STEPS),
    }),
  },
  {
    weight: 2,
    arbitrary: fc.record({
      kind: fc.constant("restoreOvertakenAt"),
      step: fc.constantFrom(...RESTORE_STEPS),
    }),
  },
  {
    weight: 2,
    arbitrary: fc.record({
      kind: fc.constant("restoreWorktree"),
      fails: failedRestore,
    }),
  },
  { weight: 1, arbitrary: fc.constant<Action>({ kind: "reopen" }) },
);

const PLAN: Action = { kind: "write", name: "plan.md" };
const NOTES: Action = { kind: "write", name: "notes.md" };
const ARCHIVE: Action = { kind: "archive", fails: null };
const RESTORE: Action = { kind: "restore", fails: null };

function oracleOf(
  lending: (sabotage: World["sabotage"]) => Lend,
): Oracle<History> {
  return {
    name: "the archives and the restores of one task",
    owns: ["packages/core/src/modules/archive/archive.service.ts"],
    laws: LAWS,
    limits: LIMITS,
    checkpoints: {
      lost: "no-document-is-lost",
      documents: "documents-outlive-the-worktree",
      task: "a-task-is-archived-or-restored",
      lanes: "an-archived-task-keeps-no-lane",
      commits: "an-archive-loses-no-commit",
      "call:archive-run": "the-archive-run-says-what-is-left",
      "call:restore-run": "the-restore-run-says-what-failed",
      "stop:archive-run": "a-stop-finishes-the-cleanup",
      "stop:restore-run": "a-stop-replays-no-restore",
    },
    histories: fc.noShrink(
      fc.array(action, { minLength: 1, maxLength: MAX_ACTIONS }),
    ),
    constructed: {
      "a detached commit archived, restored, archived again, then left for a branch":
        [
          { kind: "commitDetached" },
          ARCHIVE,
          RESTORE,
          ARCHIVE,
          { kind: "reopen" },
          RESTORE,
          { kind: "switchBranch" },
          ARCHIVE,
          RESTORE,
        ],
      "a detached commit whose worktree was deleted": [
        { kind: "commitDetached" },
        { kind: "deleteFolder" },
        { kind: "restoreWorktree", fails: null },
        { kind: "deleteFolder" },
        ARCHIVE,
        RESTORE,
      ],
      "two lanes, then an archive tried again after its removal failed": [
        { kind: "addLane" },
        { kind: "addLane" },
        { kind: "archive", fails: "removal" },
        { kind: "reopen" },
      ],
      "a lane whose task's worktree was deleted": [
        { kind: "addLane" },
        { kind: "deleteFolder" },
        ARCHIVE,
      ],
      "archived again after a restore cut at its documents": [
        PLAN,
        ARCHIVE,
        { kind: "restoreCutAt", step: "documents" },
        NOTES,
        ARCHIVE,
        RESTORE,
      ],
      "archived again after a restore that failed at its documents": [
        PLAN,
        ARCHIVE,
        { kind: "restore", fails: "documents" },
        NOTES,
        ARCHIVE,
        RESTORE,
      ],
      "archived while a kept document cannot be written, then once it can": [
        PLAN,
        ARCHIVE,
        { kind: "restoreBlockedOn", name: "plan.md" },
        NOTES,
        { kind: "archiveBlockedOn", name: "plan.md" },
        ARCHIVE,
        RESTORE,
      ],
      "restored while a kept document cannot be written, then once it can": [
        PLAN,
        ARCHIVE,
        { kind: "restoreBlockedOn", name: "plan.md" },
        { kind: "restoreBlockedOn", name: "plan.md" },
        RESTORE,
      ],
      "every failed archive tried again by a restart": [
        PLAN,
        { kind: "archive", fails: "sessions" },
        { kind: "reopen" },
        RESTORE,
        { kind: "archive", fails: "documents" },
        { kind: "reopen" },
      ],
      "a removal that fails, then a restore": [
        PLAN,
        { kind: "archive", fails: "removal" },
        { kind: "restore", fails: "worktree" },
        { kind: "restore", fails: "launch" },
        { kind: "restoreTwice" },
      ],
      "an archive cut at each step": [
        { kind: "archiveCutAt", step: "leaving" },
        { kind: "archiveCutAt", step: "teardown" },
        RESTORE,
        { kind: "archiveCutAt", step: "documents" },
        RESTORE,
        { kind: "archiveCutAt", step: "removal" },
      ],
      "a restore cut at each step": [
        ARCHIVE,
        { kind: "restoreCutAt", step: "leaving" },
        { kind: "restoreCutAt", step: "worktree" },
        { kind: "restoreCutAt", step: "launch" },
        ARCHIVE,
        { kind: "restoreCutAt", step: "documents" },
      ],
      "an archive overtaken by a restore at each step": [
        { kind: "archiveOvertakenAt", step: "teardown" },
        PLAN,
        { kind: "archiveOvertakenAt", step: "documents" },
        { kind: "archiveOvertakenAt", step: "removal" },
      ],
      "a restore overtaken by an archive at each step": [
        PLAN,
        ARCHIVE,
        { kind: "restoreOvertakenAt", step: "worktree" },
        { kind: "restoreOvertakenAt", step: "documents" },
        { kind: "restoreOvertakenAt", step: "launch" },
      ],
      "a restore with no kept copy overtaken before its documents": [
        { kind: "deleteFolder" },
        ARCHIVE,
        { kind: "restoreOvertakenAt", step: "worktree" },
      ],
      "a missing worktree brought back after each failure": [
        { kind: "deleteFolder" },
        { kind: "restoreWorktree", fails: "worktree" },
        { kind: "restoreWorktree", fails: "documents" },
        { kind: "restoreWorktree", fails: "launch" },
        { kind: "restoreWorktree", fails: null },
      ],
    },
    model,
    driver: driverWith(() => undefined, lending),
    reach: {
      states: [
        "archive:none",
        ...FAILED_ARCHIVE_STEPS.map((step) => `archive:${step}`),
        "archiveCutAt:leaving",
        ...ARCHIVE_STEPS.map((step) => `archiveCutAt:${step}`),
        ...ARCHIVE_STEPS.map((step) => `archiveOvertakenAt:${step}`),
        "restore:none",
        ...RESTORE_STEPS.map((step) => `restore:${step}`),
        "restoreTwice",
        "restoreCutAt:leaving",
        ...RESTORE_STEPS.map((step) => `restoreCutAt:${step}`),
        ...RESTORE_STEPS.map((step) => `restoreOvertakenAt:${step}`),
        "restoreWorktree:none",
        ...RESTORE_STEPS.map((step) => `restoreWorktree:${step}`),
        "archive-after-a-cut-restore",
        "restore-blocked",
        "archive-blocked",
        "restore-run-left",
        "archive-run-left",
        "archive-with-lanes",
        "archive-detached",
        "archive-switched",
      ],
      classify,
    },
    calibrations: [
      {
        name: "an archive that keeps no detached commit",
        laws: ["an-archive-loses-no-commit"],
        driver: driverWith(({ git }) => {
          vi.spyOn(git, "setRef").mockResolvedValue(true);
        }, lending),
      },
      {
        name: "a cleanup that keeps no document",
        laws: ["no-document-is-lost", "documents-outlive-the-worktree"],
        driver: driverWith(({ module }) => {
          vi.spyOn(
            module.get(WorktreeService),
            "keepDocuments",
          ).mockResolvedValue({ kept: [], skipped: [] });
        }, lending),
      },
      {
        name: "a restore that says nothing of what it could not write",
        laws: ["a-task-is-archived-or-restored", "no-document-is-lost"],
        driver: driverWith(({ disk }) => {
          const real = disk.putBackDocuments.bind(disk);
          vi.spyOn(disk, "putBackDocuments").mockImplementation(
            async (input) => {
              const placed = await real(input);
              return placed === null ? null : { ...placed, failed: [] };
            },
          );
        }, lending),
      },
      {
        name: "an archive run that is never deleted",
        laws: [
          "the-archive-run-says-what-is-left",
          "a-stop-finishes-the-cleanup",
        ],
        driver: driverWith(({ runs }) => {
          vi.spyOn(runs, "delete").mockResolvedValue(false);
        }, lending),
      },
      {
        name: "a restore run that is never deleted",
        laws: ["the-restore-run-says-what-failed", "a-stop-replays-no-restore"],
        driver: driverWith(({ restoreRuns }) => {
          vi.spyOn(restoreRuns, "delete").mockResolvedValue(false);
        }, lending),
      },
      {
        name: "a cleanup that leaves the lane worktrees",
        laws: ["an-archived-task-keeps-no-lane"],
        driver: driverWith(({ git }) => {
          const removal = vi.spyOn(git, "removeWorktree");
          const remove = removal.getMockImplementation();
          removal.mockImplementation((input) =>
            input.force !== "even-locked" && remove !== undefined
              ? remove(input)
              : Promise.resolve("removed"),
          );
        }, lending),
      },
      {
        name: "a restore that leaves the task off",
        laws: ["a-task-is-archived-or-restored"],
        driver: driverWith(({ module }) => {
          vi.spyOn(module.get(TaskService), "turnOn").mockResolvedValue(true);
        }, lending),
      },
    ],
  };
}

oracleSuite(oracleOf(bedOfItsOwn), { runs: RUNS });

exhaustiveSuite<History, History, Action>(oracleOf(oneBedUntilAStop), {
  starts: {
    "a task with a document": [PLAN],
    "an archived task": [PLAN, ARCHIVE],
    "a restore that failed at its documents": [
      PLAN,
      ARCHIVE,
      { kind: "restore", fails: "documents" },
    ],
  },
  actions: {
    "make a lane": { kind: "addLane" },
    "commit on a detached HEAD": { kind: "commitDetached" },
    "write another document": NOTES,
    "write the document again": PLAN,
    "erase the document": { kind: "erase", name: "plan.md" },
    "delete the worktree's folder": { kind: "deleteFolder" },
    archive: ARCHIVE,
    "archive, its sessions stay on": { kind: "archive", fails: "sessions" },
    "archive, its documents not kept": {
      kind: "archive",
      fails: "documents",
    },
    "archive, its worktree not removed": { kind: "archive", fails: "removal" },
    "archive, the document cannot be put back": {
      kind: "archiveBlockedOn",
      name: "plan.md",
    },
    "archive, restored before its documents are kept": {
      kind: "archiveOvertakenAt",
      step: "documents",
    },
    restore: RESTORE,
    "restore, its worktree not made": { kind: "restore", fails: "worktree" },
    "restore, its launch fails": { kind: "restore", fails: "launch" },
    "restore, the document cannot be put back": {
      kind: "restoreBlockedOn",
      name: "plan.md",
    },
    "restore twice at once": { kind: "restoreTwice" },
    "restore, archived before its documents are back": {
      kind: "restoreOvertakenAt",
      step: "documents",
    },
    "bring the worktree back": { kind: "restoreWorktree", fails: null },
    "stop during the removal": { kind: "archiveCutAt", step: "removal" },
    "stop before the documents are back": {
      kind: "restoreCutAt",
      step: "documents",
    },
    restart: { kind: "reopen" },
  },
  history: ({ start: first, actions }) => [...first, ...actions],
  admissible: null,
  state: null,
});
