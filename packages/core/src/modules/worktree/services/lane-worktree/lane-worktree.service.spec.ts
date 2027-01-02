import { spawnSync } from "node:child_process";
import {
  access,
  chmod,
  mkdir,
  mkdtemp,
  readFile,
  realpath,
  rm,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { GitService } from "@repo/core/modules/git/git.service";
import { ProcessService } from "@repo/core/modules/process/process.service";
import {
  LANE_WORKTREE_REPOSITORY,
  type LaneWorktreeRepositoryPort,
} from "@repo/core/modules/worktree/database/lane-worktree/lane-worktree.repository.port";
import { WORKTREE_DB } from "@repo/core/modules/worktree/database/worktree.tables";
import { LaneWorktreeAggregate } from "@repo/core/modules/worktree/domain/lane-worktree/lane-worktree.aggregate";
import { WorktreeService } from "@repo/core/modules/worktree/worktree.service";
import {
  bootRealProcessService,
  type RealProcessBed,
} from "@repo/core/test-utils/process-testing";
import { seedFlowRun } from "@repo/core/test-utils/script-testing";
import {
  bootTaskCreation,
  realGitAndDisk,
  type TaskCreationBed,
} from "@repo/core/test-utils/task-creation-testing";
import { type Kysely, sql } from "kysely";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const TASK = "0190a3c2-7b1e-7c00-8000-000000000001";
const RUN = "0190a3c2-7b1e-7c00-8000-0000000000f1";
const RUN_SAME_MINUTE = "0190a3c2-9c4d-7c00-8000-0000000000f2";
const LANE_A = "0190a3c2-7b1e-7c00-8000-0000000000a1";
const LANE_B = "0190a3c2-7b1e-7c00-8000-0000000000b1";

const SETUP_ENV = {
  PATH: process.env.PATH ?? "/usr/bin:/bin",
  HOME: process.env.HOME ?? tmpdir(),
  GIT_CONFIG_NOSYSTEM: "1",
  GIT_CONFIG_GLOBAL: "/dev/null",
  GIT_AUTHOR_NAME: "Test",
  GIT_AUTHOR_EMAIL: "test@example.invalid",
  GIT_COMMITTER_NAME: "Test",
  GIT_COMMITTER_EMAIL: "test@example.invalid",
};

function git(cwd: string, ...args: string[]): string {
  const result = spawnSync("git", args, { cwd, env: SETUP_ENV });
  if (result.status !== 0) {
    const why = result.error?.message ?? String(result.stderr);
    throw new Error(
      `git ${args.join(" ")} failed (status ${result.status}, signal ${result.signal}): ${why}`,
    );
  }
  return String(result.stdout).trim();
}

async function exists(path: string): Promise<boolean> {
  try {
    await access(path);
    return true;
  } catch {
    return false;
  }
}

function committed(path: string, message: string): string {
  git(path, "commit", "--quiet", "--allow-empty", "-m", message);
  return git(path, "rev-parse", "HEAD");
}

function savedLane(input: {
  id: string;
  runId: string;
  path: string;
}): LaneWorktreeAggregate {
  return LaneWorktreeAggregate.start({
    state: [],
    parentSeq: 0,
    taskId: TASK,
    seq: 2,
    name: "parts-api",
    at: new Date("2026-12-01T10:00:00.000Z"),
    ...input,
  });
}

describe("WorktreeService lanes, on this device's git and disk", () => {
  let processes: RealProcessBed;
  let bed: TaskCreationBed;
  let top: string;
  let root: string;
  let taskPath: string;
  let first: string;

  beforeEach(async () => {
    top = await realpath(await mkdtemp(join(tmpdir(), "verdikt-lanes-")));
    root = join(top, "platform");
    git(top, "init", "--quiet", "--initial-branch=main", root);
    await writeFile(join(root, "readme.md"), "one\n");
    git(root, "add", "readme.md");
    git(root, "commit", "--quiet", "-m", "first");
    first = git(root, "rev-parse", "HEAD");
    await writeFile(join(root, "readme.md"), "two\n");
    git(root, "commit", "--quiet", "-am", "second");
    processes = await bootRealProcessService();
    bed = await bootTaskCreation({
      overrides: realGitAndDisk({
        processes: processes.service,
        path: SETUP_ENV.PATH,
        keptDocuments: join(top, "archived-documents"),
      }),
    });
    const repoId = await bed.seedRepo(root);
    await sql`insert into task (id, org_id, owner, title, repo_name, position) values (${TASK}, 'org', 'owner', 'Split', 'platform', 1)`.execute(
      bed.module.get<symbol, Kysely<unknown>>(WORKTREE_DB),
    );
    await seedFlowRun(bed.module, { runId: RUN, taskId: TASK });
    await seedFlowRun(bed.module, { runId: RUN_SAME_MINUTE, taskId: TASK });
    const view = await bed.module.get(WorktreeService).create(
      {
        taskId: TASK,
        repoId,
        repoRoot: root,
        repoName: "platform",
        title: "Split the parts",
        prompt: "Split the parts",
      },
      () => Promise.resolve(),
    );
    taskPath = view.path ?? "";
  });

  afterEach(async () => {
    await bed.module.close();
    await processes.close();
    await rm(top, { recursive: true, force: true });
  });

  function lane(seq: number, name: string) {
    return {
      taskId: TASK,
      runId: RUN,
      parentSeq: 0,
      seq,
      name,
      commit: first,
      state: [] as readonly string[],
    };
  }

  it("adds one detached worktree per lane at the commit, next to the task's worktree, and removes them", async () => {
    const worktrees = bed.module.get(WorktreeService);

    const added = await worktrees.addLanes([
      lane(2, "parts-api"),
      lane(3, "parts-web"),
    ]);

    const api = `${taskPath}.lanes/0000000000f1/parts-api`;
    expect(added).toEqual([
      {
        place: expect.objectContaining({
          seq: 2,
          name: "parts-api",
          path: api,
        }),
        failure: null,
      },
      {
        place: expect.objectContaining({
          seq: 3,
          path: `${taskPath}.lanes/0000000000f1/parts-web`,
        }),
        failure: null,
      },
    ]);
    expect(git(api, "rev-parse", "HEAD")).toBe(first);
    expect(
      (await worktrees.lanesOfTask(TASK)).map((place) => place.name),
    ).toEqual(["parts-api", "parts-web"]);
    expect((await worktrees.lanesOfTask(TASK))[0]?.path).toBe(api);

    await worktrees.removeLanes(added.map((one) => one.place.laneId));

    expect(await exists(api)).toBe(false);
    expect(await exists(`${taskPath}.lanes`)).toBe(false);
    expect(git(root, "worktree", "list")).not.toContain(".lanes");
    await expect(worktrees.lanesOfTask(TASK)).resolves.toEqual([]);
  });

  it("fails one lane git cannot add without stopping the others", async () => {
    const added = await bed.module
      .get(WorktreeService)
      .addLanes([
        lane(2, "parts-api"),
        { ...lane(3, "parts-web"), commit: "0".repeat(40) },
      ]);

    expect(added.map((one) => one.failure)).toEqual([
      null,
      `Git could not add the lane worktree at ${"0".repeat(40)}.`,
    ]);
    expect(await exists(`${taskPath}.lanes/0000000000f1/parts-api`)).toBe(true);
  });

  it("has a lane ready only once it is filled, so one a stopped host left half filled goes at the next start", async () => {
    const worktrees = bed.module.get(WorktreeService);
    const step = { taskId: TASK, runId: RUN, seq: 2 };
    const filling = Promise.withResolvers<string>();
    const held = Promise.withResolvers<null>();
    const adding = worktrees.addLanes([
      {
        ...lane(2, "parts-api"),
        fill: async (place) => {
          filling.resolve(place.path);
          await held.promise;
          return null;
        },
      },
    ]);
    const path = await filling.promise;
    expect(await exists(path)).toBe(true);
    await expect(worktrees.laneAt(step)).resolves.toBeNull();

    await worktrees.onApplicationBootstrap();

    expect(await exists(path)).toBe(false);
    await expect(worktrees.lanesOfTask(TASK)).resolves.toEqual([]);
    held.resolve(null);
    await adding;
  });

  it("gives the reason a lane could not be filled, and removes it like any other", async () => {
    const worktrees = bed.module.get(WorktreeService);

    const [added] = await worktrees.addLanes([
      {
        ...lane(2, "parts-api"),
        fill: () => Promise.resolve("No room left."),
      },
    ]);

    expect(added?.failure).toBe("No room left.");
    const step = { taskId: TASK, runId: RUN, seq: 2 };
    await expect(worktrees.laneAt(step)).resolves.toBeNull();
    await worktrees.removeLanesOfSteps({ ...step, seqs: [2] });
    expect(await exists(added?.place.path ?? "")).toBe(false);
    await expect(worktrees.lanesOfTask(TASK)).resolves.toEqual([]);
  });

  it("fails alone a lane whose filling throws, and makes it again on the next try", async () => {
    const worktrees = bed.module.get(WorktreeService);
    const step = { taskId: TASK, runId: RUN };
    const broken = {
      ...lane(2, "parts-api"),
      fill: () => Promise.reject(new Error("the disk is gone")),
    };

    const added = await worktrees.addLanes([broken, lane(3, "parts-web")]);

    expect(added.map(({ failure }) => failure)).toEqual([
      "The files of the task could not be put in the lane worktree.",
      null,
    ]);
    await expect(worktrees.laneAt({ ...step, seq: 2 })).resolves.toBeNull();
    await expect(worktrees.laneAt({ ...step, seq: 3 })).resolves.not.toBeNull();

    await worktrees.addLanes([lane(2, "parts-api")]);

    await expect(worktrees.laneAt({ ...step, seq: 2 })).resolves.not.toBeNull();
    await expect(worktrees.lanesOfTask(TASK)).resolves.toHaveLength(2);
  });

  it("finds a lane by its step, and removes only the lanes of the steps it is given", async () => {
    const worktrees = bed.module.get(WorktreeService);
    await worktrees.addLanes([
      lane(2, "parts-api"),
      lane(3, "parts-web"),
      lane(5, "parts-db"),
    ]);

    const web = await worktrees.laneAt({ taskId: TASK, runId: RUN, seq: 3 });
    await worktrees.removeLanesOfSteps({
      taskId: TASK,
      runId: RUN,
      seqs: [2, 5],
    });

    expect(web?.name).toBe("parts-web");
    await expect(
      worktrees.laneAt({ taskId: TASK, runId: RUN, seq: 4 }),
    ).resolves.toBeNull();
    expect(
      (await worktrees.lanesOfTask(TASK)).map((place) => place.name),
    ).toEqual(["parts-web"]);
  });

  it("keeps under a ref of the run what a lane left uncommitted, before it removes the lane", async () => {
    const worktrees = bed.module.get(WorktreeService);
    const [added] = await worktrees.addLanes([lane(2, "parts-api")]);
    const { path, laneId } = added?.place ?? { path: "", laneId: "" };
    await writeFile(join(path, "readme.md"), "changed\n");
    await writeFile(join(path, "new.md"), "new\n");

    await worktrees.removeLanesOfSteps({
      taskId: TASK,
      runId: RUN,
      seqs: [2, 3],
    });

    expect(await exists(path)).toBe(false);
    const ref = `refs/verdikt/runs/${TASK}/lanes/${laneId}/${first.slice(0, 12)}`;
    expect(git(root, "show", `${ref}:readme.md`)).toBe("changed");
    expect(git(root, "show", `${ref}:new.md`)).toBe("new");
  });

  it("ends an archive's removal of a lane only once the removal under way kept its work, so no ref comes after", async () => {
    const worktrees = bed.module.get(WorktreeService);
    const gitService = bed.module.get(GitService);
    const [added] = await worktrees.addLanes([lane(2, "parts-api")]);
    const { path, laneId } = added?.place ?? { path: "", laneId: "" };
    await writeFile(join(path, "new.md"), "new\n");
    const order: string[] = [];
    const held = Promise.withResolvers<null>();
    const setRef = gitService.setRef.bind(gitService);
    const keeping = vi
      .spyOn(gitService, "setRef")
      .mockImplementationOnce(async (input) => {
        await held.promise;
        const done = await setRef(input);
        order.push("kept");
        return done;
      });
    const closing = worktrees.removeLanesOfSteps({
      taskId: TASK,
      runId: RUN,
      seqs: [2, 3],
    });
    await vi.waitFor(() => {
      expect(keeping).toHaveBeenCalledTimes(1);
    });

    const archive = async (): Promise<void> => {
      await worktrees.removeLanes([laneId]);
      order.push("archived");
    };
    const archived = archive();
    setTimeout(() => {
      held.resolve(null);
    }, 300);
    await Promise.all([closing, archived]);

    expect(order).toEqual(["kept", "archived"]);
    await expect(worktrees.lanesOfTask(TASK)).resolves.toEqual([]);
  });

  it("removes no lane whose changes git could not keep", async () => {
    const worktrees = bed.module.get(WorktreeService);
    const [added] = await worktrees.addLanes([lane(2, "parts-api")]);
    const path = added?.place.path ?? "";
    await writeFile(join(path, "new.md"), "new\n");
    vi.spyOn(bed.module.get(GitService), "snapshot").mockResolvedValueOnce(
      null,
    );

    await worktrees.removeLanesOfSteps({
      taskId: TASK,
      runId: RUN,
      seqs: [2, 3],
    });

    expect(await exists(join(path, "new.md"))).toBe(true);
    await expect(worktrees.lanesOfTask(TASK)).resolves.toHaveLength(1);
  });

  it("removes again the lanes whose removal failed and those of runs that are over, and leaves the lanes of the others", async () => {
    const worktrees = bed.module.get(WorktreeService);
    const over = "0190a3c3-7b1e-7c00-8000-0000000000f2";
    await seedFlowRun(bed.module, { runId: over, taskId: TASK });
    const [stuck, , left] = await worktrees.addLanes([
      lane(2, "parts-api"),
      lane(3, "parts-web"),
      { ...lane(2, "parts-api"), runId: over },
    ]);
    vi.spyOn(
      bed.module.get(GitService),
      "removeWorktree",
    ).mockRejectedValueOnce(new Error("git is gone"));
    await worktrees.removeLanesOfSteps({ taskId: TASK, runId: RUN, seqs: [2] });
    await expect(worktrees.lanesOfTask(TASK)).resolves.toHaveLength(3);

    await worktrees.removeLanesLeft((runId) => Promise.resolve(runId === over));

    expect(
      (await worktrees.lanesOfTask(TASK)).map((place) => place.name),
    ).toEqual(["parts-web"]);
    expect(await exists(stuck?.place.path ?? "")).toBe(false);
    expect(await exists(left?.place.path ?? "")).toBe(false);
    expect(await exists(`${taskPath}.lanes/0000000000f1/parts-web`)).toBe(true);
    expect(await exists(`${taskPath}.lanes/0000000000f2`)).toBe(false);
  });

  it("removes a lane whose folder an earlier removal broke, once what it left was kept", async () => {
    const worktrees = bed.module.get(WorktreeService);
    const [added] = await worktrees.addLanes([lane(2, "parts-api")]);
    const path = added?.place.path ?? "";
    const step = { taskId: TASK, runId: RUN, seqs: [2] };
    vi.spyOn(
      bed.module.get(GitService),
      "removeWorktree",
    ).mockResolvedValueOnce("failed");
    await worktrees.removeLanesOfSteps(step);
    await rm(join(path, ".git"));

    await worktrees.removeLanesOfSteps(step);

    await expect(worktrees.lanesOfTask(TASK)).resolves.toEqual([]);
    expect(await exists(path)).toBe(false);
    expect(git(root, "worktree", "list")).not.toContain(".lanes");
  });

  it("keeps a lane that lost its .git and whose files were never kept, until its task is archived", async () => {
    const worktrees = bed.module.get(WorktreeService);
    const [added] = await worktrees.addLanes([lane(2, "parts-api")]);
    const { path, laneId } = added?.place ?? { path: "", laneId: "" };
    await rm(join(path, ".git"));

    await worktrees.removeLanesOfSteps({ taskId: TASK, runId: RUN, seqs: [2] });

    expect(await exists(join(path, "readme.md"))).toBe(true);
    await expect(worktrees.lanesOfTask(TASK)).resolves.toHaveLength(1);
    await worktrees.removeLanes([laneId]);
    expect(await exists(path)).toBe(false);
  });

  it("removes a lane that lost its .git and holds nothing", async () => {
    const worktrees = bed.module.get(WorktreeService);
    const [added] = await worktrees.addLanes([lane(2, "parts-api")]);
    const path = added?.place.path ?? "";
    await rm(path, { recursive: true });
    await mkdir(path);

    await worktrees.removeLanesOfSteps({ taskId: TASK, runId: RUN, seqs: [2] });

    await expect(worktrees.lanesOfTask(TASK)).resolves.toEqual([]);
    expect(await exists(path)).toBe(false);
  });

  it("forgets, for an archive only, a lane whose folder cannot be deleted once git no longer lists it, and logs the folder", async () => {
    const worktrees = bed.module.get(WorktreeService);
    const [added] = await worktrees.addLanes([lane(2, "parts-api")]);
    const { path, laneId } = added?.place ?? { path: "", laneId: "" };
    const locked = join(path, "locked");
    await mkdir(locked);
    await writeFile(join(locked, "root-owned.txt"), "docker\n");
    await chmod(locked, 0o555);

    await worktrees.removeLanesOfSteps({ taskId: TASK, runId: RUN, seqs: [2] });
    await expect(worktrees.lanesOfTask(TASK)).resolves.toHaveLength(1);
    await worktrees.removeLanes([laneId]);

    const stayed = await exists(join(locked, "root-owned.txt"));
    await chmod(locked, 0o755);
    expect(stayed).toBe(true);
    expect(git(root, "worktree", "list")).not.toContain(".lanes");
    await expect(worktrees.lanesOfTask(TASK)).resolves.toEqual([]);
    expect(
      bed.logger.entries
        .filter(
          ({ message }) => message === "the folder of a lane worktree stayed",
        )
        .at(-1)?.fields,
    ).toMatchObject({ laneId, runId: RUN, path });
  });

  it("lets no process start in a lane between the last look at its processes and its removal", async () => {
    const worktrees = bed.module.get(WorktreeService);
    const [added] = await worktrees.addLanes([lane(2, "parts-api")]);
    const path = added?.place.path ?? "";
    const gitService = bed.module.get(GitService);
    const snapshot = gitService.snapshot.bind(gitService);
    const session = {
      owner: {
        kind: "session" as const,
        id: "0190a3c2-7b1e-7c00-8000-0000000000e1",
      },
      command: "/bin/sleep",
      args: ["60"],
      cwd: path,
    };
    let started: Promise<string> = Promise.resolve("never asked");
    vi.spyOn(gitService, "snapshot").mockImplementationOnce(async (input) => {
      started = bed.module
        .get(ProcessService)
        .start(session)
        .then(
          () => "started",
          () => "refused",
        );
      await started;
      return snapshot(input);
    });

    await worktrees.removeLanesOfSteps({ taskId: TASK, runId: RUN, seqs: [2] });

    await expect(started).resolves.toBe("refused");
    expect(await exists(path)).toBe(false);
  });

  it("lets processes start again in a lane that stays", async () => {
    const worktrees = bed.module.get(WorktreeService);
    const [added] = await worktrees.addLanes([lane(2, "parts-api")]);
    const path = added?.place.path ?? "";
    vi.spyOn(bed.module.get(GitService), "snapshot").mockResolvedValueOnce(
      null,
    );
    await worktrees.removeLanesOfSteps({ taskId: TASK, runId: RUN, seqs: [2] });

    const started = await bed.module.get(ProcessService).start({
      owner: { kind: "terminal", id: "0190a3c2-7b1e-7c00-8000-0000000000e2" },
      command: "/bin/sleep",
      args: ["60"],
      cwd: path,
    });

    await expect(bed.module.get(ProcessService).reap(started.id)).resolves.toBe(
      "killed",
    );
  });

  function laneRows(): LaneWorktreeRepositoryPort {
    return bed.module.get<symbol, LaneWorktreeRepositoryPort>(
      LANE_WORKTREE_REPOSITORY,
      { strict: false },
    );
  }

  it("gives two runs started in the same minute lane folders of their own, so removing one leaves the other", async () => {
    const worktrees = bed.module.get(WorktreeService);
    const [mine] = await worktrees.addLanes([lane(2, "parts-api")]);
    const [theirs] = await worktrees.addLanes([
      { ...lane(2, "parts-api"), runId: RUN_SAME_MINUTE },
    ]);

    await worktrees.removeLanes([theirs?.place.laneId ?? ""]);

    expect(theirs?.failure).toBeNull();
    expect(theirs?.place.path).not.toBe(mine?.place.path);
    expect(await exists(mine?.place.path ?? "")).toBe(true);
  });

  it("forgets a lane git could not add without touching the folder another lane holds", async () => {
    const worktrees = bed.module.get(WorktreeService);
    const lanes = laneRows();
    const path = `${taskPath}.lanes/0190a3c2/parts-api`;
    git(root, "worktree", "add", "--quiet", "--detach", path, first);
    const live = savedLane({ id: LANE_A, runId: RUN, path });
    live.ready(new Date());
    const failed = savedLane({ id: LANE_B, runId: RUN_SAME_MINUTE, path });
    failed.fail("Git could not add it.", new Date());
    await lanes.save(live);
    await lanes.save(failed);
    const teardown = vi.fn(() => Promise.resolve());
    worktrees.tearsDownLanesWith(teardown);

    await worktrees.removeLanes([LANE_B]);

    expect(await exists(join(path, "readme.md"))).toBe(true);
    expect(teardown).not.toHaveBeenCalled();
    await expect(lanes.getById(LANE_B)).resolves.toBeNull();
    await worktrees.removeLanes([LANE_A]);
    expect(await exists(path)).toBe(false);
    expect(await exists(`${taskPath}.lanes`)).toBe(false);
  });

  it("removes neither of two lanes that hold the same folder, until their task is archived, which removes the folder once and forgets both", async () => {
    const worktrees = bed.module.get(WorktreeService);
    const lanes = laneRows();
    const path = `${taskPath}.lanes/0190a3c2/parts-api`;
    git(root, "worktree", "add", "--quiet", "--detach", path, first);
    for (const [id, runId] of [
      [LANE_A, RUN],
      [LANE_B, RUN_SAME_MINUTE],
    ] as const) {
      const saved = savedLane({ id, runId, path });
      saved.ready(new Date());
      await lanes.save(saved);
    }

    await worktrees.removeLanesOfSteps({ taskId: TASK, runId: RUN, seqs: [2] });

    expect(await exists(join(path, "readme.md"))).toBe(true);
    await expect(lanes.getById(LANE_B)).resolves.not.toBeNull();

    await worktrees.removeLanes([LANE_A, LANE_B]);
    expect(await exists(path)).toBe(false);
    await expect(worktrees.lanesOfTask(TASK)).resolves.toEqual([]);
  });

  it("keeps a lane whose commit git could not read, since that is not an empty lane", async () => {
    const worktrees = bed.module.get(WorktreeService);
    const [added] = await worktrees.addLanes([lane(2, "parts-api")]);
    const path = added?.place.path ?? "";
    await writeFile(join(path, "new.md"), "new\n");
    vi.spyOn(bed.module.get(GitService), "head").mockResolvedValue(null);

    await worktrees.removeLanesOfSteps({
      taskId: TASK,
      runId: RUN,
      seqs: [2],
    });

    expect(await exists(join(path, "new.md"))).toBe(true);
    await expect(worktrees.lanesOfTask(TASK)).resolves.toHaveLength(1);
  });

  it("keeps a lane git failed to remove whose commit it cannot read either, even for an archive", async () => {
    const worktrees = bed.module.get(WorktreeService);
    const [added] = await worktrees.addLanes([lane(2, "parts-api")]);
    const path = added?.place.path ?? "";
    const gitService = bed.module.get(GitService);
    vi.spyOn(gitService, "head").mockResolvedValue(null);
    vi.spyOn(gitService, "removeWorktree").mockResolvedValue("failed");

    await worktrees.removeLanes([added?.place.laneId ?? ""]);

    expect(await exists(join(path, "readme.md"))).toBe(true);
  });

  it("keeps the ignored documents, artifacts and state of a lane, and none of its other ignored files", async () => {
    const worktrees = bed.module.get(WorktreeService);
    const [added] = await worktrees.addLanes([
      { ...lane(2, "parts-api"), state: ["state.json", "absent.json"] },
    ]);
    const { path, laneId } = added?.place ?? { path: "", laneId: "" };
    await writeFile(
      join(root, ".git", "info", "exclude"),
      ".verdikt/\nstate.json\nnode_modules/\n",
    );
    for (const folder of [
      ".verdikt/tasks/split",
      ".verdikt/runs/r1",
      "node_modules",
    ]) {
      await mkdir(join(path, folder), { recursive: true });
      await writeFile(join(path, folder, "file.md"), `${folder}\n`);
    }
    await writeFile(join(path, "state.json"), "{}\n");

    await worktrees.removeLanesOfSteps({
      taskId: TASK,
      runId: RUN,
      seqs: [2],
    });

    expect(await exists(path)).toBe(false);
    const [ref] = git(
      root,
      "for-each-ref",
      "--format=%(refname)",
      `refs/verdikt/runs/${TASK}/lanes/${laneId}`,
    ).split("\n");
    expect(
      git(root, "ls-tree", "-r", "--name-only", ref ?? "").split("\n"),
    ).toEqual([
      ".verdikt/runs/r1/file.md",
      ".verdikt/tasks/split/file.md",
      "readme.md",
      "state.json",
    ]);
  });

  async function laneIds(): Promise<string[]> {
    const lanes = await bed.module.get(WorktreeService).lanesOfTask(TASK);
    return lanes.map(({ laneId }) => laneId);
  }

  it("puts a lane away with its ignored state, and removes the lanes of the other runs", async () => {
    const worktrees = bed.module.get(WorktreeService);
    const [mine, other] = await worktrees.addLanes([
      { ...lane(2, "parts-api"), state: ["state.json"] },
      { ...lane(2, "parts-api"), runId: RUN_SAME_MINUTE },
    ]);
    const { path, laneId } = mine?.place ?? { path: "", laneId: "" };
    await writeFile(join(root, ".git", "info", "exclude"), "state.json\n");
    await writeFile(join(path, "state.json"), "{}\n");
    const input = { taskId: TASK, runIds: [RUN], repoRoot: root };

    await expect(worktrees.clearLanes(input)).resolves.toBe(true);

    expect(await exists(path)).toBe(false);
    expect(await exists(other?.place.path ?? "")).toBe(false);
    await expect(laneIds()).resolves.toEqual([laneId]);
    await expect(worktrees.clearLanes(input)).resolves.toBe(true);
    await expect(laneIds()).resolves.toEqual([laneId]);

    await expect(worktrees.bringLanesBack(TASK)).resolves.toBe(true);

    expect(await readFile(join(path, "state.json"), "utf8")).toBe("{}\n");
  });

  it("puts away nothing of a lane a process holds, and leaves it as it was", async () => {
    const worktrees = bed.module.get(WorktreeService);
    const [added] = await worktrees.addLanes([lane(2, "parts-api")]);
    vi.spyOn(
      bed.module.get(ProcessService),
      "closeFolders",
    ).mockResolvedValueOnce(false);

    await expect(
      worktrees.clearLanes({ taskId: TASK, runIds: [RUN], repoRoot: root }),
    ).resolves.toBe(false);

    await expect(
      worktrees.laneAt({ taskId: TASK, runId: RUN, seq: 2 }),
    ).resolves.toEqual(added?.place);
  });

  it("forgets a lane whose folder is gone with nothing kept of it", async () => {
    const worktrees = bed.module.get(WorktreeService);
    const [added] = await worktrees.addLanes([lane(2, "parts-api")]);
    await rm(added?.place.path ?? "", { recursive: true });

    await expect(
      worktrees.clearLanes({ taskId: TASK, runIds: [RUN], repoRoot: root }),
    ).resolves.toBe(true);
    await expect(laneIds()).resolves.toEqual([]);
  });

  it("puts away a lane whose folder an interrupted archive left without git, since its work was kept", async () => {
    const worktrees = bed.module.get(WorktreeService);
    const [added] = await worktrees.addLanes([lane(2, "parts-api")]);
    const { path, laneId } = added?.place ?? { path: "", laneId: "" };
    await writeFile(join(path, "new.ts"), "new\n");
    const input = { taskId: TASK, runIds: [RUN], repoRoot: root };
    const saved = vi
      .spyOn(
        bed.module.get<symbol, LaneWorktreeRepositoryPort>(
          LANE_WORKTREE_REPOSITORY,
        ),
        "save",
      )
      .mockRejectedValueOnce(new Error("the database is locked"))
      .mockRejectedValueOnce(new Error("the database is locked"));
    await expect(worktrees.clearLanes(input)).rejects.toThrow("locked");
    expect(saved).toHaveBeenCalled();
    expect(await exists(path)).toBe(false);

    await expect(worktrees.clearLanes(input)).resolves.toBe(true);
    await expect(laneIds()).resolves.toEqual([laneId]);
    await expect(worktrees.bringLanesBack(TASK)).resolves.toBe(true);

    expect(await readFile(join(path, "new.ts"), "utf8")).toBe("new\n");
  });

  it("keeps the commits a lane made after a removal that failed, beside what that removal kept", async () => {
    const worktrees = bed.module.get(WorktreeService);
    const [added] = await worktrees.addLanes([lane(2, "parts-api")]);
    const { path, laneId } = added?.place ?? { path: "", laneId: "" };
    const step = { taskId: TASK, runId: RUN, seqs: [2] };
    await writeFile(join(path, "readme.md"), "before\n");
    vi.spyOn(
      bed.module.get(GitService),
      "removeWorktree",
    ).mockResolvedValueOnce("locked");
    await worktrees.removeLanesOfSteps(step);
    git(path, "commit", "--quiet", "-am", "after");
    const after = git(path, "rev-parse", "HEAD");

    await worktrees.removeLanesOfSteps(step);

    const refs = `refs/verdikt/runs/${TASK}/lanes/${laneId}`;
    expect(await exists(path)).toBe(false);
    expect(git(root, "show", `${refs}/${first.slice(0, 12)}:readme.md`)).toBe(
      "before",
    );
    expect(git(root, "rev-parse", `${refs}/${after.slice(0, 12)}^`)).toBe(
      after,
    );
  });

  function keptFrom(laneId: string): string[] {
    return git(
      root,
      "rev-list",
      "--glob",
      `refs/verdikt/runs/${TASK}/lanes/${laneId}/*`,
    ).split("\n");
  }

  it("keeps the commits only the history of a lane's HEAD still names, of a rebase it stopped in or a commit it moved away from", async () => {
    const worktrees = bed.module.get(WorktreeService);
    const added = await worktrees.addLanes([
      lane(2, "rebasing"),
      lane(3, "moved"),
    ]);
    const [rebasing, moved] = added.map(({ place }) => place);
    const at = rebasing?.path ?? "";
    await writeFile(join(at, "readme.md"), "mine\n");
    git(at, "commit", "--quiet", "-am", "conflicts");
    const ahead = committed(at, "ahead");
    await writeFile(join(at, "readme.md"), "not committed\n");
    spawnSync("git", ["rebase", "--quiet", "--autostash", "main"], {
      cwd: at,
      env: SETUP_ENV,
    });
    const autostash = (
      await readFile(
        join(
          git(at, "rev-parse", "--absolute-git-dir"),
          "rebase-merge",
          "autostash",
        ),
        "utf8",
      )
    ).trim();
    const away = moved?.path ?? "";
    const one = committed(away, "one");
    git(away, "checkout", "--quiet", first);
    const two = committed(away, "two");
    git(away, "reset", "--quiet", "--hard", first);

    await worktrees.removeLanesOfSteps({
      taskId: TASK,
      runId: RUN,
      seqs: [2, 3],
    });

    expect(await exists(at)).toBe(false);
    expect(await exists(away)).toBe(false);
    expect(keptFrom(rebasing?.laneId ?? "")).toEqual(
      expect.arrayContaining([ahead, autostash]),
    );
    expect(keptFrom(moved?.laneId ?? "")).toEqual(
      expect.arrayContaining([one, two]),
    );
  });

  it("keeps a lane whose earlier commits git cannot list", async () => {
    const worktrees = bed.module.get(WorktreeService);
    const [added] = await worktrees.addLanes([lane(2, "parts-api")]);
    const path = added?.place.path ?? "";
    const folder = git(path, "rev-parse", "--absolute-git-dir");
    await mkdir(join(folder, "rebase-merge"));
    await writeFile(
      join(folder, "rebase-merge", "autostash"),
      `${"1".repeat(40)}\n`,
    );

    await worktrees.removeLanesOfSteps({ taskId: TASK, runId: RUN, seqs: [2] });

    expect(await exists(path)).toBe(true);
  });

  it("makes a lane whose checkout is whole though a hook of the repository failed after it", async () => {
    const hook = join(root, ".git", "hooks", "post-checkout");
    await writeFile(hook, "#!/bin/sh\nexit 2\n");
    await chmod(hook, 0o755);
    const worktrees = bed.module.get(WorktreeService);

    const [added] = await worktrees.addLanes([lane(2, "parts-api")]);

    const path = added?.place.path ?? "";
    expect(added?.failure).toBeNull();
    await writeFile(join(path, "new.md"), "new\n");
    await worktrees.removeLanesOfSteps({ taskId: TASK, runId: RUN, seqs: [2] });
    expect(await exists(path)).toBe(false);
    expect(
      git(
        root,
        "show",
        `refs/verdikt/runs/${TASK}/lanes/${added?.place.laneId ?? ""}/last:new.md`,
      ),
    ).toBe("new");
  });

  it("fails a lane whose folder git already had, keeps what it holds when it goes, and makes the lane again", async () => {
    const worktrees = bed.module.get(WorktreeService);
    const path = `${taskPath}.lanes/0000000000f1/parts-api`;
    git(root, "worktree", "add", "--quiet", "--detach", path, first);
    await writeFile(join(path, "new.md"), "new\n");

    const [failed] = await worktrees.addLanes([lane(2, "parts-api")]);
    expect(failed?.failure).toBe(
      `Git could not add the lane worktree at ${first}.`,
    );
    expect(await exists(join(path, "new.md"))).toBe(true);
    const [again] = await worktrees.addLanes([lane(2, "parts-api")]);

    expect(again?.failure).toBeNull();
    expect(await exists(join(path, "new.md"))).toBe(false);
    expect(
      git(
        root,
        "show",
        `refs/verdikt/runs/${TASK}/lanes/${failed?.place.laneId ?? ""}/last:new.md`,
      ),
    ).toBe("new");
  });

  it("removes a lane whose .git names a folder that is gone, once what it left was kept", async () => {
    const worktrees = bed.module.get(WorktreeService);
    const [added, never] = await worktrees.addLanes([
      lane(2, "parts-api"),
      lane(3, "parts-web"),
    ]);
    const paths = [added, never].map((one) => one?.place.path ?? "");
    vi.spyOn(
      bed.module.get(GitService),
      "removeWorktree",
    ).mockResolvedValueOnce("failed");
    await worktrees.removeLanesOfSteps({ taskId: TASK, runId: RUN, seqs: [2] });
    for (const path of paths) {
      await rm(git(path, "rev-parse", "--absolute-git-dir"), {
        recursive: true,
      });
    }

    await worktrees.removeLanesOfSteps({
      taskId: TASK,
      runId: RUN,
      seqs: [2, 3],
    });

    expect(await exists(paths[0] ?? "")).toBe(false);
    expect(await exists(join(paths[1] ?? "", "readme.md"))).toBe(true);
  });

  it("keeps a lane whose submodule has files its status hides, or commits it moved away from", async () => {
    const library = join(top, "library");
    git(top, "init", "--quiet", "--initial-branch=main", library);
    committed(library, "lib");
    const local = ["-c", "protocol.file.allow=always"];
    git(root, ...local, "submodule", "--quiet", "add", library, "lib");
    git(root, "commit", "--quiet", "-m", "with lib");
    const commit = git(root, "rev-parse", "HEAD");
    const worktrees = bed.module.get(WorktreeService);
    const added = await worktrees.addLanes([
      { ...lane(2, "hidden"), commit },
      { ...lane(3, "moved"), commit },
      { ...lane(4, "same"), commit },
    ]);
    const paths = added.map(({ place }) => place.path);
    for (const path of paths) {
      git(path, ...local, "submodule", "--quiet", "update", "--init");
    }
    const [hidden = "", moved = ""] = paths.map((path) => join(path, "lib"));
    git(hidden, "config", "status.showUntrackedFiles", "no");
    await writeFile(join(hidden, "new.md"), "new\n");
    const start = git(moved, "rev-parse", "HEAD");
    committed(moved, "own");
    git(moved, "checkout", "--quiet", start);

    await worktrees.removeLanesOfSteps({
      taskId: TASK,
      runId: RUN,
      seqs: [2, 3, 4],
    });

    await expect(
      Promise.all(paths.map((path) => exists(path))),
    ).resolves.toEqual([true, true, false]);
  });

  it("removes a lane whose submodule is as its step started, off every remote branch or with a tag off them, and keeps one with work of its own", async () => {
    const library = join(top, "library");
    git(top, "init", "--quiet", "--initial-branch=main", library);
    git(library, "commit", "--quiet", "--allow-empty", "-m", "lib");
    const local = ["-c", "protocol.file.allow=always"];
    git(root, ...local, "submodule", "--quiet", "add", library, "lib");
    git(library, "checkout", "--quiet", "--detach");
    git(library, "commit", "--quiet", "--allow-empty", "-m", "off");
    git(library, "tag", "v1");
    const off = git(library, "rev-parse", "HEAD");
    git(library, "checkout", "--quiet", "main");
    git(root, "commit", "--quiet", "-m", "on a branch");
    const branched = git(root, "rev-parse", "HEAD");
    git(join(root, "lib"), ...local, "fetch", "--quiet", "--tags");
    git(join(root, "lib"), "checkout", "--quiet", off);
    git(root, "commit", "--quiet", "-am", "off every branch");
    const pinned = git(root, "rev-parse", "HEAD");
    const worktrees = bed.module.get(WorktreeService);
    const added = await worktrees.addLanes([
      { ...lane(2, "tagged"), commit: branched },
      { ...lane(3, "pinned"), commit: pinned },
      { ...lane(4, "moved"), commit: pinned },
      { ...lane(5, "stashed"), commit: pinned },
    ]);
    const paths = added.map(({ place }) => place.path);
    for (const path of paths) {
      git(path, ...local, "submodule", "--quiet", "update", "--init");
      git(join(path, "lib"), ...local, "fetch", "--quiet", "--tags");
    }
    const [tagged = "", kept = "", moved = "", stashed = ""] = paths;
    git(join(moved, "lib"), "commit", "--quiet", "--allow-empty", "-m", "own");
    git(moved, "commit", "--quiet", "-am", "names its own commit");
    await writeFile(join(stashed, "lib", "new.md"), "new\n");
    git(join(stashed, "lib"), "stash", "--quiet", "--include-untracked");

    await worktrees.removeLanesOfSteps({
      taskId: TASK,
      runId: RUN,
      seqs: [2, 3, 4, 5],
    });

    await expect(
      Promise.all([tagged, kept, moved, stashed].map((path) => exists(path))),
    ).resolves.toEqual([false, false, true, true]);
  });

  it("keeps a lane whose submodule holds uncommitted work", async () => {
    const library = join(top, "library");
    git(top, "init", "--quiet", "--initial-branch=main", library);
    await writeFile(join(library, "lib.ts"), "lib\n");
    git(library, "add", "lib.ts");
    git(library, "commit", "--quiet", "-m", "lib");
    const local = ["-c", "protocol.file.allow=always"];
    git(root, ...local, "submodule", "--quiet", "add", library, "lib");
    git(root, "commit", "--quiet", "-m", "with lib");
    const worktrees = bed.module.get(WorktreeService);
    const commit = git(root, "rev-parse", "HEAD");
    const added = await worktrees.addLanes([
      { ...lane(2, "parts-api"), commit },
      { ...lane(3, "parts-web"), commit },
    ]);
    const paths = added.map(({ place }) => place.path);
    for (const path of paths) {
      git(path, ...local, "submodule", "--quiet", "update", "--init");
    }
    await writeFile(join(paths[0] ?? "", "lib", "lib.ts"), "changed\n");

    await worktrees.removeLanesOfSteps({
      taskId: TASK,
      runId: RUN,
      seqs: [2, 3],
    });

    expect(await exists(join(paths[0] ?? "", "lib", "lib.ts"))).toBe(true);
    expect(await exists(paths[1] ?? "")).toBe(false);
  });

  it("keeps a lane that holds a repository of its own with commits no remote has", async () => {
    const worktrees = bed.module.get(WorktreeService);
    const [added] = await worktrees.addLanes([lane(2, "parts-api")]);
    const nested = join(added?.place.path ?? "", "nested");
    git(top, "init", "--quiet", "--initial-branch=main", nested);
    await writeFile(join(nested, "new.md"), "new\n");
    git(nested, "add", "new.md");
    git(nested, "commit", "--quiet", "-m", "new");

    await worktrees.removeLanesOfSteps({
      taskId: TASK,
      runId: RUN,
      seqs: [2],
    });

    expect(await exists(join(nested, "new.md"))).toBe(true);
  });

  it("removes no lane while a process works in it, whoever asks, and removes it once the process is gone", async () => {
    const worktrees = bed.module.get(WorktreeService);
    const [added] = await worktrees.addLanes([lane(2, "parts-api")]);
    const { path, laneId } = added?.place ?? { path: "", laneId: "" };
    const started = await bed.module.get(ProcessService).start({
      owner: { kind: "session", id: "0190a3c2-7b1e-7c00-8000-0000000000e1" },
      command: "/bin/sleep",
      args: ["60"],
      cwd: path,
    });
    const step = { taskId: TASK, runId: RUN, seqs: [2] };

    await worktrees.removeLanesOfSteps(step);
    await worktrees.removeLanes([laneId]);
    await worktrees.removeLanesLeft(() => Promise.resolve(true));

    expect(await exists(join(path, "readme.md"))).toBe(true);
    await bed.module.get(ProcessService).reap(started.id);
    await worktrees.removeLanesOfSteps(step);
    expect(await exists(path)).toBe(false);
  });

  it("removes a lane whose task's worktree folder is gone from the disk", async () => {
    const worktrees = bed.module.get(WorktreeService);
    const [added] = await worktrees.addLanes([lane(2, "parts-api")]);
    await rm(taskPath, { recursive: true, force: true });

    await worktrees.removeLanes([added?.place.laneId ?? ""]);

    await expect(worktrees.lanesOfTask(TASK)).resolves.toEqual([]);
    expect(await exists(added?.place.path ?? "")).toBe(false);
  });

  it("stops what still runs in a lane when it removes the lane", async () => {
    const worktrees = bed.module.get(WorktreeService);
    const [added] = await worktrees.addLanes([lane(2, "parts-api")]);
    const reap = vi.spyOn(bed.module.get(ProcessService), "reapOwner");

    await worktrees.removeLanes([added?.place.laneId ?? ""]);

    expect(reap).toHaveBeenCalledWith({
      kind: "lane-worktree",
      id: added?.place.laneId,
    });
  });

  it("keeps the lane when git keeps its worktree, and removes it on the next try", async () => {
    const worktrees = bed.module.get(WorktreeService);
    const [added] = await worktrees.addLanes([lane(2, "parts-api")]);
    const laneId = added?.place.laneId ?? "";
    vi.spyOn(
      bed.module.get(GitService),
      "removeWorktree",
    ).mockResolvedValueOnce("locked");

    await worktrees.removeLanes([laneId]);
    const kept = await worktrees.lanesOfTask(TASK);
    await worktrees.removeLanes([laneId]);

    expect(kept.map((place) => place.laneId)).toEqual([laneId]);
    await expect(worktrees.lanesOfTask(TASK)).resolves.toEqual([]);
    expect(await exists(added?.place.path ?? "")).toBe(false);
  });

  it("removes a lane whose task's worktree folder was deleted by hand", async () => {
    const worktrees = bed.module.get(WorktreeService);
    const [added] = await worktrees.addLanes([lane(2, "parts-api")]);
    const path = added?.place.path ?? "";
    await rm(taskPath, { recursive: true, force: true });

    await worktrees.removeLanes([added?.place.laneId ?? ""]);

    await expect(worktrees.lanesOfTask(TASK)).resolves.toEqual([]);
    expect(await exists(path)).toBe(false);
    expect(git(root, "worktree", "list")).not.toContain(".lanes");
  });

  it("removes a lane whose folder and task's worktree folder were both deleted by hand", async () => {
    const worktrees = bed.module.get(WorktreeService);
    const [added] = await worktrees.addLanes([lane(2, "parts-api")]);
    await rm(`${taskPath}.lanes`, { recursive: true, force: true });
    await rm(taskPath, { recursive: true, force: true });

    await worktrees.removeLanes([added?.place.laneId ?? ""]);

    await expect(worktrees.lanesOfTask(TASK)).resolves.toEqual([]);
  });

  it("removes the lanes a stopped host left being made, worktree and folder too, even when git still locks them, so the lanes can be added again", async () => {
    const lanes = bed.module.get<symbol, LaneWorktreeRepositoryPort>(
      LANE_WORKTREE_REPOSITORY,
      { strict: false },
    );
    const path = `${taskPath}.lanes/0000000000f1/parts-api`;
    const left = LaneWorktreeAggregate.start({
      state: [],
      parentSeq: 0,
      id: "0190a3c2-7b1e-7c00-8000-0000000000c1",
      taskId: TASK,
      runId: RUN,
      seq: 2,
      name: "parts-api",
      path,
      at: new Date("2026-12-01T10:00:00.000Z"),
    });
    await lanes.save(left);
    git(root, "worktree", "add", "--quiet", "--detach", "--lock", path, first);
    const worktrees = bed.module.get(WorktreeService);

    await worktrees.onApplicationBootstrap();

    await expect(lanes.getById(left.id)).resolves.toBeNull();
    expect(await exists(path)).toBe(false);
    expect(git(root, "worktree", "list")).not.toContain(".lanes");
    const [again] = await worktrees.addLanes([lane(2, "parts-api")]);
    expect(again?.failure).toBeNull();
  });

  it("finds no lane for a step whose worktree git could not add", async () => {
    const worktrees = bed.module.get(WorktreeService);
    await worktrees.addLanes([
      { ...lane(2, "parts-api"), commit: "0".repeat(40) },
    ]);

    await expect(
      worktrees.laneAt({ taskId: TASK, runId: RUN, seq: 2 }),
    ).resolves.toBeNull();
  });

  it("replaces the lane a step already has when it adds that lane again", async () => {
    const worktrees = bed.module.get(WorktreeService);
    await worktrees.addLanes([lane(2, "parts-api")]);

    const [again] = await worktrees.addLanes([lane(2, "parts-api")]);

    expect(again?.failure).toBeNull();
    const all = await worktrees.lanesOfTask(TASK);
    expect(all.map((place) => place.laneId)).toEqual([again?.place.laneId]);
    await expect(
      worktrees.laneAt({ taskId: TASK, runId: RUN, seq: 2 }),
    ).resolves.toMatchObject({ laneId: again?.place.laneId });
  });

  it("deletes the folder of a lane git no longer knows when it removes the lane", async () => {
    const worktrees = bed.module.get(WorktreeService);
    const [added] = await worktrees.addLanes([lane(2, "parts-api")]);
    const path = added?.place.path ?? "";
    git(root, "worktree", "remove", "--force", path);
    await mkdir(path, { recursive: true });
    await writeFile(join(path, "left.txt"), "left\n");

    await worktrees.removeLanes([added?.place.laneId ?? ""]);

    await expect(worktrees.lanesOfTask(TASK)).resolves.toEqual([]);
    expect(await exists(path)).toBe(false);
  });

  it("leaves on disk a folder that is not under its task's lanes folder, and forgets its lane for an archive only", async () => {
    const lanes = bed.module.get<symbol, LaneWorktreeRepositoryPort>(
      LANE_WORKTREE_REPOSITORY,
      { strict: false },
    );
    const elsewhere = join(top, "elsewhere");
    await mkdir(elsewhere, { recursive: true });
    await writeFile(join(elsewhere, "keep.txt"), "keep\n");
    const stray = LaneWorktreeAggregate.start({
      state: [],
      parentSeq: 0,
      id: "0190a3c2-7b1e-7c00-8000-0000000000c2",
      taskId: TASK,
      runId: RUN,
      seq: 3,
      name: "parts-ui",
      path: `${taskPath}.lanes/../elsewhere`,
      at: new Date("2026-12-01T10:00:00.000Z"),
    });
    await lanes.save(stray);

    const worktrees = bed.module.get(WorktreeService);
    await worktrees.removeLanesOfSteps({ taskId: TASK, runId: RUN, seqs: [3] });
    await expect(lanes.getById(stray.id)).resolves.not.toBeNull();
    await worktrees.removeLanes([stray.id]);

    await expect(lanes.getById(stray.id)).resolves.toBeNull();
    expect(await exists(join(elsewhere, "keep.txt"))).toBe(true);
  });
});
