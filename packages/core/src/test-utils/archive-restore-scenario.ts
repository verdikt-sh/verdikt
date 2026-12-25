import { mkdtemp, realpath, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { ScriptService } from "@repo/core/modules/script/script.service";
import { TaskService } from "@repo/core/modules/task/task.service";
import { WorktreeService } from "@repo/core/modules/worktree/worktree.service";
import {
  type ArchiveBed,
  type ArchiveReopenedBed,
  bootArchives,
  reopenArchives,
} from "@repo/core/test-utils/archive-run-testing";
import { portFailures } from "@repo/core/test-utils/port-failures";
import {
  fileDatabase,
  SCRIPT_TEST_WORKTREES,
  scriptTaskId,
} from "@repo/core/test-utils/script-testing";
import type {
  Mode,
  PlayedScenario,
  Sabotage,
  ServiceLaw,
  ServiceScenario,
} from "@repo/core/test-utils/service-player";
import { vi } from "vitest";

type Documents = Readonly<Record<string, string>>;

interface RunState {
  step: string;
  failure: string | null;
}

interface State {
  archived: boolean;
  on: boolean;
  worktree: Documents | null;
  kept: Documents | null;
  archiveRun: RunState | null;
  restoreRun: RunState | null;
  presence: string;
}

export interface ArchiveWorld {
  first: ArchiveBed;
  bed: ArchiveBed | ArchiveReopenedBed;
  top: string;
  launchHeld: PromiseWithResolvers<void>;
}

export interface ArchiveSeen {
  atOnce: State;
  afterAStart: State;
  afterAnotherCycle: State;
  anotherCycle: string;
}

const TASK = scriptTaskId(1);
const TITLE = "Fix the login";
const SLUG = "fix-the-login";
const WORKTREE = `${SCRIPT_TEST_WORKTREES}/${SLUG}`;
const TASK_FOLDER = `.verdikt/tasks/${SLUG}`;
const TEARDOWN_MS = 200;
const READ_CAP = 1000;
const PLAN = "The plan";
const WRITTEN: Documents = { "task.md": TITLE, "plan.md": PLAN };

function lackingIn(documents: Documents | null): string[] {
  return Object.entries(WRITTEN)
    .filter(([name, text]) => documents?.[name] !== text)
    .map(([name]) => name);
}

function lostIn({ worktree, kept }: State): string[] {
  return lackingIn({ ...kept, ...worktree });
}

export const ARCHIVE_LAWS: readonly ServiceLaw<ArchiveSeen>[] = [
  {
    id: "no-document-is-lost",
    statement:
      "a document the user wrote is in the worktree or in the kept copy, whatever failed and wherever the host stopped",
    authority:
      'ADR-0088 "The task\'s documents are kept outside the worktree, whole or not at all"; ADR-0090 "keeps its branch and its documents"',
    offence: ({ atOnce, afterAStart, afterAnotherCycle }) => {
      const lost = {
        atOnce: lostIn(atOnce),
        afterAStart: lostIn(afterAStart),
        afterAnotherCycle: lostIn(afterAnotherCycle),
      };
      return Object.values(lost).some((names) => names.length > 0)
        ? lost
        : null;
    },
  },
  {
    id: "no-run-is-left-stuck",
    statement:
      "after the next start, an archive run or a restore run is gone or says why it failed",
    authority:
      'ADR-0090 "A stop resumes at the next start"; ADR-0091 "a row stopped at `worktree` or `documents` fails as `interrupted`", "a row stopped at `launch` or `resume` is deleted"',
    offence: ({ afterAStart: { archiveRun, restoreRun } }) =>
      archiveRun?.failure === null || restoreRun?.failure === null
        ? { archiveRun, restoreRun }
        : null,
  },
  {
    id: "an-archived-task-is-cleaned-or-says-why",
    statement:
      "after the next start, the worktree of an archived task is gone, or its archive run says why it stays",
    authority:
      'ADR-0090 "must never leave a task that looks intact after a failure", "A failure writes its reason on the row and leaves the task archived"',
    offence: ({ afterAStart }) =>
      afterAStart.archived &&
      afterAStart.worktree !== null &&
      afterAStart.archiveRun === null
        ? afterAStart
        : null,
  },
  {
    id: "a-task-that-looks-restored-is",
    statement:
      "after the next start, a task on the list has its worktree and its documents, unless its restore run or its presence says what is missing",
    authority:
      'ADR-0091 "must never leave a task that looks restored with no way to see why it is not"; ADR-0092 for a missing worktree',
    offence: ({ afterAStart }) => {
      const { archived, restoreRun, worktree, presence } = afterAStart;
      const saysWhy = restoreRun !== null || presence === "missing";
      return !archived && !saysWhy && lackingIn(worktree).length > 0
        ? afterAStart
        : null;
    },
  },
  {
    id: "the-task-can-always-be-brought-back",
    statement:
      "once nothing fails any more, the task is archived and restored again: on, with its worktree and its documents, and no run left",
    authority:
      'ADR-0091 "restoring it again replays every step from the worktree"',
    offence: ({ afterAnotherCycle, anotherCycle: outcome }) => {
      const { archived, on, worktree, archiveRun, restoreRun } =
        afterAnotherCycle;
      const isBack =
        !archived &&
        on &&
        outcome === "done" &&
        archiveRun === null &&
        restoreRun === null &&
        lackingIn(worktree).length === 0;
      return isBack ? null : { outcome, afterAnotherCycle };
    },
  },
];

function optionsIn(top: string) {
  return {
    teardownMs: TEARDOWN_MS,
    dialect: fileDatabase(join(top, "app.db")),
  };
}

function linkGitToTheDisk({ git, disk }: ArchiveBed): void {
  const add = git.addWorktree.bind(git);
  const remove = git.removeWorktree.bind(git);
  git.addWorktree = async (input) => {
    const failure = await add(input);
    if (failure === null) disk.makeFolder(input.path);
    return failure;
  };
  git.removeWorktree = async (input) => {
    const removal = await remove(input);
    if (removal === "removed") disk.dropFolder(input.path);
    return removal;
  };
}

async function open(): Promise<ArchiveWorld> {
  const top = await realpath(await mkdtemp(join(tmpdir(), "verdikt-faults-")));
  const first = await bootArchives(optionsIn(top));
  linkGitToTheDisk(first);
  await first.createTask({ index: 1, title: TITLE });
  first.disk.makeFolder(WORKTREE);
  first.disk.writeFile({
    path: `${WORKTREE}/${TASK_FOLDER}/plan.md`,
    content: PLAN,
  });
  return {
    first,
    bed: first,
    top,
    launchHeld: Promise.withResolvers(),
  };
}

async function startAgain(
  world: ArchiveWorld,
  { stopped, startAgain: resume }: PlayedScenario,
): Promise<void> {
  if (!stopped) await world.bed.module.close();
  await resume();
  const bed = await reopenArchives(world.first, optionsIn(world.top));
  Object.assign(world, { bed });
  await bed.archives.whenReady();
  await bed.settled(1);
}

function worktreeOf({ first: { disk } }: ArchiveWorld): Documents {
  const folder = `${WORKTREE}/${TASK_FOLDER}/`;
  return Object.fromEntries(
    [...disk.files]
      .filter(([path]) => path.startsWith(folder))
      .map(([path, content]) => [path.slice(folder.length), content]),
  );
}

async function keptOf({
  first: { disk },
}: ArchiveWorld): Promise<Documents | null> {
  const paths = await disk.keptDocuments(TASK);
  if (paths === null) return null;
  const kept: Record<string, string> = {};
  for (const path of paths) {
    const bytes = await disk.readKeptDocument({
      taskId: TASK,
      path,
      maxBytes: READ_CAP,
    });
    kept[path.slice(TASK_FOLDER.length + 1)] =
      bytes === null ? "" : new TextDecoder().decode(bytes);
  }
  return kept;
}

async function stateOf(world: ArchiveWorld): Promise<State> {
  const { bed, first } = world;
  const tasks = bed.module.get(TaskService);
  const isPresent = (await first.disk.presence(WORKTREE)) === "present";
  const archiveRun = await bed.runs.getById(TASK);
  const restoreRun = await bed.restoreRuns.getById(TASK);
  return {
    archived: await tasks.isArchived(TASK),
    on: (await tasks.stateOf(TASK)) === "on",
    worktree: isPresent ? worktreeOf(world) : null,
    kept: await keptOf(world),
    archiveRun:
      archiveRun === null
        ? null
        : { step: archiveRun.step, failure: archiveRun.failure },
    restoreRun:
      restoreRun === null
        ? null
        : { step: restoreRun.step, failure: restoreRun.failure?.cause ?? null },
    presence: (await bed.worktreePresence(1)).kind,
  };
}

async function anotherCycle(
  world: ArchiveWorld,
  { archived, restoreRun, presence }: State,
): Promise<string> {
  const { bed } = world;
  if (archived || restoreRun !== null) {
    await bed.restore(1);
    await bed.restoreSettled(1);
  } else if (presence === "missing") {
    await bed.restoreWorktree(1, "kept");
    await bed.restoreSettled(1);
  }
  await bed.archive(1);
  await bed.settled(1);
  await bed.restore(1);
  return (await bed.restoreSettled(1)).outcome;
}

async function observe(
  world: ArchiveWorld,
  played: PlayedScenario,
): Promise<ArchiveSeen> {
  if (played.stopped) await startAgain(world, played);
  const atOnce = await stateOf(world);
  if (!played.stopped) await startAgain(world, played);
  const afterAStart = await stateOf(world);
  const outcome = await anotherCycle(world, afterAStart);
  return {
    atOnce,
    afterAStart,
    afterAnotherCycle: await stateOf(world),
    anotherCycle: outcome,
  };
}

const SILENT_PUT_BACK: Sabotage<ArchiveWorld> = {
  name: "a restore that says nothing of a document it could not write",
  mode: "faults",
  laws: ["no-document-is-lost", "a-task-that-looks-restored-is"],
  apply: ({ bed }) => {
    const worktrees = bed.module.get(WorktreeService);
    const putBack = worktrees.putBackDocuments.bind(worktrees);
    vi.spyOn(worktrees, "putBackDocuments").mockImplementation(
      async (taskId) => {
        const placed = await putBack(taskId);
        return placed === null ? null : { ...placed, failed: [] };
      },
    );
  },
};

function followLaunch({ bed, launchHeld }: ArchiveWorld): void {
  const scripts = bed.module.get(ScriptService);
  const runHeld = scripts.runHeld.bind(scripts);
  vi.spyOn(scripts, "runHeld").mockImplementation(async (input) => {
    await runHeld(input);
    if (input.script === "launch") launchHeld.resolve();
  });
}

async function launchAgainIfItFailed({
  bed,
  launchHeld,
}: ArchiveWorld): Promise<void> {
  await launchHeld.promise;
  const scripts = bed.module.get(ScriptService);
  let status: string | null = null;
  for await (const { state } of scripts.watchRun({
    taskId: TASK,
    script: "launch",
    after: 0,
  })) {
    status = state?.status ?? status;
  }
  if (status === "failed") await scripts.run(TASK, "launch");
}

async function restoreAsTheUserWould(world: ArchiveWorld): Promise<void> {
  await world.bed.restore(1);
  const settled = world.bed.restoreSettled(1);
  await Promise.race([
    settled,
    launchAgainIfItFailed(world).then(() => settled),
  ]);
}

export function archiveScenario(
  modes: readonly Mode[],
): ServiceScenario<ArchiveWorld, ArchiveSeen> {
  return {
    name: "archiving a task then restoring it",
    owns: [
      "packages/core/src/modules/archive/services/archive-run/archive-run.service.ts",
      "packages/core/src/modules/archive/services/restore-run/restore-run.service.ts",
    ],
    laws: ARCHIVE_LAWS,
    limits:
      "One Personal task with no script of its own, on SQLite in one process. Git and the disk are the fakes, whose contracts are checked against the real ones elsewhere; the calls that answer at once, such as a signal to a process, are not controlled. The user runs `launch` again when it failed, since a restore waits for it to pass (ADR-0091).",
    modes,
    open,
    control: (ports, world) => {
      ports.watchModule(world.bed.module);
      followLaunch(world);
    },
    operations: {
      archive: async ({ bed }) => {
        await bed.archive(1);
        await bed.settled(1);
      },
      restore: restoreAsTheUserWould,
    },
    failures: portFailures,
    stops: true,
    observe,
    close: async ({ bed, top }) => {
      await bed.module.close();
      await rm(top, { recursive: true, force: true });
    },
    sabotages: [SILENT_PUT_BACK],
  };
}
