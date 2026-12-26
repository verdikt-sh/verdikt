import type { WorktreeRecreation } from "@repo/core/modules/worktree/services/worktree-recreation/worktree-recreation.service";
import type { WorktreeRemoval } from "@repo/core/modules/worktree/services/worktree-removal/worktree-removal.service";
import { WorktreeService } from "@repo/core/modules/worktree/worktree.service";
import {
  type ActionOf,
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
  bootTaskCreation,
  type TaskCreationBed,
} from "@repo/core/test-utils/task-creation-testing";
import * as fc from "fast-check";
import { afterAll, vi } from "vitest";

type Step =
  | { kind: "remove"; task: number; discard: boolean }
  | { kind: "recreate"; task: number; branch: "kept" | "new-from-base" };

type Action =
  | { kind: "create"; title: number; fails: "add" | "task-file" | null }
  | Step
  | { kind: "together"; steps: [Step, Step] }
  | { kind: "edit"; task: number }
  | { kind: "deleteFolder"; task: number }
  | { kind: "deleteBranch"; task: number }
  | { kind: "unlock"; task: number }
  | { kind: "lockByOther"; task: number }
  | { kind: "occupy"; task: number };

type History = Action[];

const LAWS: Law[] = [
  {
    id: "a-new-worktree-takes-a-free-name",
    statement:
      "a creation answers a worktree on a branch and in a folder no other task ever took, or its failure and no place; a failed one is never made again",
    authority:
      'worktree GLOSSARY "Branch name": "unique in the repo", "Worktree failure": "never made again on its own"; ADR-0088: "avoids, by name, every folder of the repository\'s worktrees folder that git still holds"; worktree.service.spec "does not reuse the folder of a worktree it failed to make"',
  },
  {
    id: "a-removal-says-what-is-left",
    statement:
      "a removal stops on a lock of someone else, and on uncommitted work unless told to discard it, and otherwise leaves neither entry nor folder of its own",
    authority:
      'ADR-0088: "with --force only when the user chose to discard uncommitted work", "refuses [...] an entry locked by anyone but verdikt:<task id>"',
  },
  {
    id: "a-recreation-never-picks-the-base-alone",
    statement:
      "a recreation brings back only a missing folder, on the kept branch or on a new one as asked, and names what stops it otherwise",
    authority:
      'ADR-0088: "It refuses a path git still holds or a folder occupies [...] and a stale entry at the path that anyone but the task has locked"; ADR-0092: "The host never picks on its own to start the branch again from the base"',
  },
  {
    id: "only-a-chosen-discard-loses-work",
    statement:
      "after any call, every worktree git holds keeps its uncommitted files unless a removal was told to discard them, and no call leaves one without a lock",
    authority:
      'ADR-0088: "it must never delete more than the task\'s own worktree, never another task\'s", "so a worktree is never left unlocked"',
  },
  {
    id: "the-row-outlives-the-removal",
    statement:
      "a ready worktree keeps its path and its branch through every removal and recreation, and a failed one has no place",
    authority:
      'ADR-0088: "The worktree row survives the removal. The row keeps the path and the branch"',
  },
];

const TITLES = [
  { title: "Fix", slug: "fix" },
  { title: "fix!", slug: "fix" },
  { title: "Fix 2", slug: "fix-2" },
  { title: "修复", slug: "task" },
] as const;

const MAX_ACTIONS = 14;
const HISTORIES_PER_BED = 150;
const FIRST_NAME = "ada";
const OTHER_LOCK = "someone else";

const taskPick = fc.nat(5);
const step: fc.Arbitrary<Step> = fc.oneof(
  fc.record({
    kind: fc.constant("remove" as const),
    task: taskPick,
    discard: fc.boolean(),
  }),
  fc.record({
    kind: fc.constant("recreate" as const),
    task: taskPick,
    branch: fc.constantFrom("kept" as const, "new-from-base" as const),
  }),
);

const histories: fc.Arbitrary<History> = fc.array(
  fc.oneof(
    {
      weight: 3,
      arbitrary: fc.record({
        kind: fc.constant("create" as const),
        title: fc.nat(TITLES.length - 1),
        fails: fc.constantFrom(
          null,
          null,
          null,
          "add" as const,
          "task-file" as const,
        ),
      }),
    },
    { weight: 4, arbitrary: step },
    {
      weight: 1,
      arbitrary: fc.record({
        kind: fc.constant("together" as const),
        steps: fc.tuple(step, step),
      }),
    },
    {
      weight: 4,
      arbitrary: fc.record({
        kind: fc.constantFrom(
          "edit" as const,
          "deleteFolder" as const,
          "deleteBranch" as const,
          "unlock" as const,
          "lockByOther" as const,
          "occupy" as const,
        ),
        task: taskPick,
      }),
    },
  ),
  { minLength: 1, maxLength: MAX_ACTIONS },
);

interface ModelEntry {
  lock: "own" | "other" | null;
  folder: boolean;
  files: number;
}

interface ModelTask {
  slug: string;
  ready: boolean;
  entry: ModelEntry | null;
  branch: boolean;
  stray: boolean;
}

interface Simulation {
  tasks: ModelTask[];
  states: string[];
  observe: Observe;
}

function isThere(task: ModelTask): boolean {
  return task.stray || task.entry?.folder === true;
}

function booksOf(tasks: readonly ModelTask[]): object[] {
  return tasks.map(({ entry, branch }) => ({
    entry: entry === null ? null : { lock: entry.lock, files: entry.files },
    branch,
  }));
}

function placesOf(tasks: readonly ModelTask[]): object[] {
  return tasks.map((task) => ({
    folder: task.ready ? task.slug : null,
    presence: !task.ready ? "unknown" : isThere(task) ? "present" : "missing",
  }));
}

function freeSlug(tasks: readonly ModelTask[], base: string): string {
  const taken = new Set(tasks.map(({ slug }) => slug));
  let slug = base;
  for (let next = 2; taken.has(slug); next += 1) {
    slug = `${base}-${String(next)}`;
  }
  return slug;
}

function removalOf(
  { states }: Simulation,
  { task, discard }: { task: ModelTask; discard: boolean },
): WorktreeRemoval {
  const { entry } = task;
  if (!task.ready) {
    states.push("removed: no worktree");
    return { git: "unregistered", disk: "unknown", stopped: "no-worktree" };
  }
  const disk = isThere(task) ? "present" : "gone";
  if (entry === null) {
    states.push("removed: already forgotten");
    return { git: "unregistered", disk, stopped: null };
  }
  if (entry.lock === "other") {
    states.push("removed: locked by other");
    return { git: "registered", disk, stopped: "locked-by-other" };
  }
  if (entry.files > 0 && !discard) {
    states.push("removed: uncommitted");
    entry.lock = "own";
    return { git: "registered", disk, stopped: "uncommitted" };
  }
  states.push(entry.files > 0 ? "removed: discarded" : "removed: clean");
  task.entry = null;
  return { git: "unregistered", disk: "gone", stopped: null };
}

function recreationOf(
  { states }: Simulation,
  { task, branch }: { task: ModelTask; branch: "kept" | "new-from-base" },
): WorktreeRecreation {
  const answer = (): WorktreeRecreation => {
    const { entry } = task;
    if (!task.ready) return { kind: "no-worktree" };
    if (isThere(task)) {
      return entry === null
        ? { kind: "path-occupied" }
        : {
            kind: "already-registered",
            branch: `${FIRST_NAME}/${task.slug}`,
          };
    }
    if (entry?.lock === "other") return { kind: "locked-by-other" };
    if (branch === "kept" && !task.branch) return { kind: "branch-missing" };
    if (branch === "new-from-base" && task.branch) {
      return { kind: "branch-unavailable" };
    }
    task.entry = { lock: "own", folder: true, files: 0 };
    task.branch = true;
    return { kind: "recreated", from: branch === "kept" ? "local" : "base" };
  };
  const recreation = answer();
  states.push(
    recreation.kind === "recreated"
      ? `recreated: ${recreation.from}`
      : `recreated: ${recreation.kind}`,
  );
  return recreation;
}

function modelStep(simulation: Simulation, taken: Step): void {
  const task = simulation.tasks[taken.task % simulation.tasks.length];
  if (task === undefined) return;
  if (taken.kind === "remove") {
    simulation.observe(
      "remove",
      removalOf(simulation, { task, discard: taken.discard }),
    );
    return;
  }
  simulation.observe(
    "recreate",
    recreationOf(simulation, { task, branch: taken.branch }),
  );
}

type Outside = Exclude<Action, Step | { kind: "create" | "together" }>;

function modelOutside(simulation: Simulation, action: Outside): void {
  const task = simulation.tasks[action.task % simulation.tasks.length];
  if (task === undefined) return;
  const { entry } = task;
  if (action.kind === "occupy") {
    if (entry === null && task.ready) task.stray = true;
    return;
  }
  if (action.kind === "deleteBranch") {
    task.branch = false;
    return;
  }
  if (action.kind === "deleteFolder") {
    task.stray = false;
    if (entry !== null) {
      entry.folder = false;
      entry.files = 0;
    }
    return;
  }
  if (entry === null) return;
  if (action.kind === "edit" && entry.folder) entry.files += 1;
  if (action.kind === "unlock") entry.lock = null;
  if (action.kind === "lockByOther") entry.lock = "other";
}

function modelCreate(
  simulation: Simulation,
  { title, fails }: ActionOf<Action, "create">,
): void {
  const { tasks, states, observe } = simulation;
  const slug = freeSlug(tasks, TITLES[title]?.slug ?? "task");
  if (tasks.some((task) => task.slug === TITLES[title]?.slug)) {
    states.push("created: name taken");
  }
  states.push(fails === null ? "created" : `created: ${fails} failed`);
  const made = fails !== "add";
  tasks.push({
    slug,
    ready: fails === null,
    entry: made ? { lock: "own", folder: true, files: 0 } : null,
    branch: made,
    stray: false,
  });
  observe("create", {
    status: fails === null ? "ready" : "failed",
    branch: fails === null ? `${FIRST_NAME}/${slug}` : null,
    failure: fails === null ? null : fails === "add" ? "timed-out" : "unknown",
  });
}

const MODEL: Handlers<Action, Simulation, void> = {
  create: modelCreate,
  remove: modelStep,
  recreate: modelStep,
  together: (simulation, { steps }) => {
    simulation.states.push("two at once");
    for (const taken of steps) modelStep(simulation, taken);
  },
  edit: modelOutside,
  deleteFolder: modelOutside,
  deleteBranch: modelOutside,
  unlock: modelOutside,
  lockByOther: modelOutside,
  occupy: modelOutside,
};

function simulate(history: History): {
  observations: Observation[];
  states: string[];
  tasks: ModelTask[];
} {
  const observations: Observation[] = [];
  const simulation: Simulation = {
    tasks: [],
    states: [],
    observe: (checkpoint, value) => {
      observations.push({ checkpoint, value });
    },
  };
  for (const action of history) {
    dispatch(MODEL, { subject: simulation, action });
    simulation.observe("books", booksOf(simulation.tasks));
    simulation.observe("places", placesOf(simulation.tasks));
  }
  return {
    observations,
    tasks: simulation.tasks,
    states:
      simulation.states.length === 0 ? ["no task yet"] : simulation.states,
  };
}

interface Bed extends TaskCreationBed {
  repoId: string;
}

const beds: Bed[] = [];
let played = 0;

function linkDiskToGit({ git, disk }: TaskCreationBed): void {
  const add = git.addWorktree.bind(git);
  const remove = git.removeWorktree.bind(git);
  vi.spyOn(git, "addWorktree").mockImplementation(async (input) => {
    const failure = await add(input);
    if (failure === null) disk.makeFolder(input.path);
    return failure;
  });
  vi.spyOn(git, "removeWorktree").mockImplementation(async (input) => {
    const removal = await remove(input);
    if (removal === "removed") disk.dropFolder(input.path);
    return removal;
  });
}

async function bedOf(index: number): Promise<Bed> {
  const current = beds.at(-1);
  if (current !== undefined && index % HISTORIES_PER_BED !== 0) return current;
  const bed = await bootTaskCreation();
  linkDiskToGit(bed);
  const made = { ...bed, repoId: await bed.seedRepo("/code/seeded") };
  beds.push(made);
  return made;
}

afterAll(async () => {
  await Promise.all(beds.map(({ module }) => module.close()));
});

interface Made {
  taskId: string;
  path: string;
  branch: string;
}

interface Run {
  bed: Bed;
  service: WorktreeService;
  root: string;
  repoName: string;
  tasks: Made[];
  observe: Observe;
  alter: (taken: Step) => Step;
}

function taskIdOf(history: number, task: number): string {
  const tail = (history * 100 + task).toString(16).padStart(12, "0");
  return `0190a3c2-7b1e-7c00-8000-${tail}`;
}

async function create(
  { bed, service, root, repoName, tasks, observe }: Run,
  { title, fails }: ActionOf<Action, "create">,
): Promise<void> {
  const taskId = taskIdOf(played, tasks.length);
  if (fails === "add") {
    vi.mocked(bed.git.addWorktree).mockResolvedValueOnce("timed-out");
  }
  if (fails === "task-file") {
    vi.spyOn(bed.disk, "writeTaskFile").mockRejectedValueOnce(
      new Error("no space left"),
    );
  }
  const { status, branch, failure } = await service.create(
    {
      taskId,
      repoId: bed.repoId,
      repoRoot: root,
      repoName,
      title: TITLES[title]?.title ?? "",
      prompt: "",
    },
    () => Promise.resolve(),
  );
  const row = await bed.worktreeRows.getById(taskId);
  tasks.push({ taskId, path: row?.path ?? "", branch: row?.branch ?? "" });
  observe("create", { status, branch, failure });
}

async function start(
  { service, root, tasks, alter }: Run,
  asked: Step,
): Promise<WorktreeRemoval | WorktreeRecreation | null> {
  const taken = alter(asked);
  const task = tasks[taken.task % tasks.length];
  if (task === undefined) return null;
  const { taskId } = task;
  return taken.kind === "remove"
    ? service.remove({
        taskId,
        repoRoot: root,
        discardUncommitted: taken.discard,
      })
    : service.recreate({ taskId, repoRoot: root, branch: taken.branch });
}

async function takeSteps(run: Run, steps: readonly Step[]): Promise<void> {
  const answers = await Promise.all(steps.map((taken) => start(run, taken)));
  for (const [index, answer] of answers.entries()) {
    const kind = steps[index]?.kind;
    if (answer !== null && kind !== undefined) run.observe(kind, answer);
  }
}

async function outside(
  { bed: { git, disk }, root, tasks }: Run,
  action: Outside,
): Promise<void> {
  const task = tasks[action.task % tasks.length];
  if (task === undefined) return;
  const { path, branch, taskId } = task;
  const at = { git: "", root, path };
  const held = git.worktreesOf(root).some((entry) => entry.path === path);
  switch (action.kind) {
    case "edit":
      if (disk.madeFolders.has(path)) git.dirty(path);
      return;
    case "deleteFolder":
      git.dropFolder(path);
      disk.dropFolder(path);
      return;
    case "deleteBranch":
      git.dropBranch(root, branch);
      return;
    case "unlock":
      await git.unlockWorktree(at);
      return;
    case "lockByOther":
      await git.unlockWorktree(at);
      await git.lockWorktree({ ...at, reason: OTHER_LOCK });
      return;
    case "occupy":
      if (!held && (await isReady(bedRow(taskId)))) {
        disk.makeFolder(path);
        git.takenPaths.add(path);
      }
  }
}

function bedRow(taskId: string): Promise<{ status: string } | null> {
  return beds.at(-1)?.worktreeRows.getById(taskId) ?? Promise.resolve(null);
}

async function isReady(
  row: Promise<{ status: string } | null>,
): Promise<boolean> {
  return (await row)?.status === "ready";
}

const DRIVER: Handlers<Action, Run, Promise<void>> = {
  create,
  remove: (run, action) => takeSteps(run, [action]),
  recreate: (run, action) => takeSteps(run, [action]),
  together: (run, { steps }) => takeSteps(run, steps),
  edit: outside,
  deleteFolder: outside,
  deleteBranch: outside,
  unlock: outside,
  lockByOther: outside,
  occupy: outside,
};

function lockOf(reason: string | null, taskId: string): string | null {
  if (reason === null) return null;
  if (reason === `verdikt:${taskId}`) return "own";
  return reason === OTHER_LOCK ? "other" : reason;
}

async function observeAll({
  bed: { git },
  service,
  root,
  tasks,
  observe,
}: Run): Promise<void> {
  const entries = git.worktreesOf(root);
  const branches = await git.branches({ git: "", root });
  const books = await Promise.all(
    tasks.map(async ({ taskId, path, branch }) => {
      const entry = entries.find((found) => found.path === path);
      const work = await git.uncommitted({ git: "", worktree: path });
      return {
        entry:
          entry === undefined
            ? null
            : {
                lock: lockOf(entry.lockReason, taskId),
                files: work.kind === "listed" ? work.total : 0,
              },
        branch: branches.includes(branch),
      };
    }),
  );
  observe("books", books);
  const places = await Promise.all(
    tasks.map(async ({ taskId }) => {
      const place = await service.placeOf(taskId);
      return {
        folder: place === null ? null : (place.path.split("/").at(-1) ?? ""),
        presence: await service.folderOf(taskId),
      };
    }),
  );
  observe("places", places);
}

function driverWith(alter: (taken: Step) => Step): Driver<History> {
  return async (history, observe) => {
    const bed = await bedOf(played);
    played += 1;
    const repoName = `platform-${String(played)}`;
    const root = `/code/${repoName}`;
    bed.git.addRepository({ root, userName: "Ada Lovelace" });
    const run: Run = {
      bed,
      service: bed.module.get(WorktreeService),
      root,
      repoName,
      tasks: [],
      observe,
      alter,
    };
    for (const action of history) {
      await dispatch(DRIVER, { subject: run, action });
      await observeAll(run);
    }
  };
}

const ORACLE: Oracle<History> = {
  name: "the worktrees of one repo",
  owns: [
    "packages/core/src/modules/worktree/services/worktree-creation/worktree-creation.service.ts",
    "packages/core/src/modules/worktree/services/worktree-removal/worktree-removal.service.ts",
    "packages/core/src/modules/worktree/services/worktree-recreation/worktree-recreation.service.ts",
    "packages/core/src/modules/worktree/domain/worktree/worktree.aggregate.ts",
  ],
  laws: LAWS,
  limits:
    "Git and the disk are the fakes their contracts hold to the real ones, joined so that git makes and deletes the folders. Remotes, a folder put by hand over an entry git still holds, a git that throws and a stop of the host are left to the example tests.",
  checkpoints: {
    create: "a-new-worktree-takes-a-free-name",
    remove: "a-removal-says-what-is-left",
    recreate: "a-recreation-never-picks-the-base-alone",
    books: "only-a-chosen-discard-loses-work",
    places: "the-row-outlives-the-removal",
  },
  histories,
  constructed: {
    "work kept by a refused removal, then discarded, then recreated": [
      { kind: "create", title: 0, fails: null },
      { kind: "edit", task: 0 },
      { kind: "remove", task: 0, discard: false },
      { kind: "remove", task: 0, discard: true },
      { kind: "remove", task: 0, discard: true },
      { kind: "recreate", task: 0, branch: "kept" },
      { kind: "recreate", task: 0, branch: "kept" },
    ],
    "a folder and its branch deleted by hand": [
      { kind: "create", title: 0, fails: null },
      { kind: "deleteFolder", task: 0 },
      { kind: "deleteBranch", task: 0 },
      { kind: "recreate", task: 0, branch: "kept" },
      { kind: "recreate", task: 0, branch: "new-from-base" },
    ],
    "a path someone took after the removal": [
      { kind: "create", title: 0, fails: null },
      { kind: "remove", task: 0, discard: false },
      { kind: "occupy", task: 0 },
      { kind: "recreate", task: 0, branch: "kept" },
      { kind: "deleteFolder", task: 0 },
      { kind: "recreate", task: 0, branch: "new-from-base" },
    ],
    "a missing folder whose entry someone else locked": [
      { kind: "create", title: 0, fails: null },
      { kind: "lockByOther", task: 0 },
      { kind: "remove", task: 0, discard: true },
      { kind: "deleteFolder", task: 0 },
      { kind: "recreate", task: 0, branch: "kept" },
    ],
  },
  model: (history) => simulate(history).observations,
  driver: driverWith((taken) => taken),
  reach: {
    states: [
      "no task yet",
      "created",
      "created: name taken",
      "created: add failed",
      "created: task-file failed",
      "removed: no worktree",
      "removed: already forgotten",
      "removed: locked by other",
      "removed: uncommitted",
      "removed: discarded",
      "removed: clean",
      "recreated: local",
      "recreated: base",
      "recreated: no-worktree",
      "recreated: already-registered",
      "recreated: path-occupied",
      "recreated: locked-by-other",
      "recreated: branch-missing",
      "recreated: branch-unavailable",
      "two at once",
    ],
    classify: (history) => simulate(history).states,
  },
  calibrations: [
    {
      name: "a removal that always discards",
      laws: ["a-removal-says-what-is-left"],
      driver: driverWith((taken) =>
        taken.kind === "remove" ? { ...taken, discard: true } : taken,
      ),
    },
    {
      name: "a recreation that starts from the base without asking",
      laws: ["a-recreation-never-picks-the-base-alone"],
      driver: driverWith((taken) =>
        taken.kind === "recreate"
          ? { ...taken, branch: "new-from-base" }
          : taken,
      ),
    },
  ],
};

oracleSuite(ORACLE, { runs: 60 });

function lastValue(trace: readonly Observation[], checkpoint: string): unknown {
  return (
    trace.findLast((observation) => observation.checkpoint === checkpoint)
      ?.value ?? null
  );
}

const REMOVE: Step = { kind: "remove", task: 0, discard: false };
const DISCARD: Step = { kind: "remove", task: 0, discard: true };
const RECREATE: Step = { kind: "recreate", task: 0, branch: "kept" };
const RECREATE_NEW: Step = {
  kind: "recreate",
  task: 0,
  branch: "new-from-base",
};

exhaustiveSuite<History, Action, Action>(ORACLE, {
  starts: {
    "a ready worktree": { kind: "create", title: 0, fails: null },
    "a worktree git could not add": { kind: "create", title: 0, fails: "add" },
    "a worktree without its task file": {
      kind: "create",
      title: 0,
      fails: "task-file",
    },
  },
  actions: {
    "create one of the same name": { kind: "create", title: 1, fails: null },
    "create one of the next name": { kind: "create", title: 2, fails: null },
    "create one without a name": { kind: "create", title: 3, fails: null },
    "create one git cannot add": { kind: "create", title: 1, fails: "add" },
    remove: REMOVE,
    "remove and discard": DISCARD,
    "remove the second": { kind: "remove", task: 1, discard: false },
    recreate: RECREATE,
    "recreate from the base": RECREATE_NEW,
    "remove twice at once": { kind: "together", steps: [REMOVE, DISCARD] },
    "recreate twice at once": {
      kind: "together",
      steps: [RECREATE, RECREATE_NEW],
    },
    "recreate while it is removed": {
      kind: "together",
      steps: [DISCARD, RECREATE],
    },
    "remove while it is recreated": {
      kind: "together",
      steps: [RECREATE, REMOVE],
    },
    "edit a file": { kind: "edit", task: 0 },
    "delete its folder": { kind: "deleteFolder", task: 0 },
    "delete its branch": { kind: "deleteBranch", task: 0 },
    unlock: { kind: "unlock", task: 0 },
    "someone else locks it": { kind: "lockByOther", task: 0 },
    "someone takes its path": { kind: "occupy", task: 0 },
  },
  history: ({ start: first, actions }) => [first, ...actions],
  admissible: null,
  state: {
    model: (history) => simulate(history).tasks,
    observed: (trace) => ({
      books: lastValue(trace, "books"),
      places: lastValue(trace, "places"),
    }),
  },
});
