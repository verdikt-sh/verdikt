import { spawnSync } from "node:child_process";
import {
  access,
  mkdir,
  mkdtemp,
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
    throw new Error(`git ${args.join(" ")} failed: ${String(result.stderr)}`);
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
    return { taskId: TASK, runId: RUN, seq, name, commit: first };
  }

  it("adds one detached worktree per lane at the commit, next to the task's worktree, and removes them", async () => {
    const worktrees = bed.module.get(WorktreeService);

    const added = await worktrees.addLanes([
      lane(2, "parts-api"),
      lane(3, "parts-web"),
    ]);

    const api = `${taskPath}.lanes/0190a3c2/parts-api`;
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
          path: `${taskPath}.lanes/0190a3c2/parts-web`,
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
    expect(await exists(`${taskPath}.lanes/0190a3c2/parts-api`)).toBe(true);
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

  it("removes the lanes a stopped host left being made, worktree and folder too, even when git still locks them, so the lanes can be added again", async () => {
    const lanes = bed.module.get<symbol, LaneWorktreeRepositoryPort>(
      LANE_WORKTREE_REPOSITORY,
      { strict: false },
    );
    const path = `${taskPath}.lanes/0190a3c2/parts-api`;
    const left = LaneWorktreeAggregate.start({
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

    await worktrees.failInterrupted();

    await expect(lanes.getById(left.id)).resolves.toBeNull();
    expect(await exists(path)).toBe(false);
    expect(git(root, "worktree", "list")).not.toContain(".lanes");
    const [again] = await worktrees.addLanes([lane(2, "parts-api")]);
    expect(again?.failure).toBeNull();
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

  it("keeps a lane whose folder is not under its task's lanes folder, and leaves that folder on disk", async () => {
    const lanes = bed.module.get<symbol, LaneWorktreeRepositoryPort>(
      LANE_WORKTREE_REPOSITORY,
      { strict: false },
    );
    const elsewhere = join(top, "elsewhere");
    await mkdir(elsewhere, { recursive: true });
    await writeFile(join(elsewhere, "keep.txt"), "keep\n");
    const stray = LaneWorktreeAggregate.start({
      id: "0190a3c2-7b1e-7c00-8000-0000000000c2",
      taskId: TASK,
      runId: RUN,
      seq: 3,
      name: "parts-ui",
      path: `${taskPath}.lanes/../elsewhere`,
      at: new Date("2026-12-01T10:00:00.000Z"),
    });
    await lanes.save(stray);

    await bed.module.get(WorktreeService).removeLanes([stray.id]);

    await expect(lanes.getById(stray.id)).resolves.not.toBeNull();
    expect(await exists(join(elsewhere, "keep.txt"))).toBe(true);
  });
});
