import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdir, mkdtemp, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { CoreCheckpointModule } from "@repo/core/modules/checkpoint/checkpoint.module";
import { CheckpointService } from "@repo/core/modules/checkpoint/checkpoint.service";
import type { ItemRef } from "@repo/core/modules/device-storage/device-storage.service";
import { PreferenceService } from "@repo/core/modules/preference/preference.service";
import { TaskService } from "@repo/core/modules/task/task.service";
import { WorktreeService } from "@repo/core/modules/worktree/worktree.service";
import { GIT_ENV } from "@repo/core/test-utils/checkpoint-testing";
import {
  deviceKindOf,
  measuredOverviewOf,
  pinIn,
  removeFrom,
  removeUnusedModules,
  runStorageUpkeep,
  STORAGE_DAY_MS,
} from "@repo/core/test-utils/device-storage-testing";
import { spoilPreference } from "@repo/core/test-utils/preference-testing";
import {
  bootRealProcessService,
  type RealProcessBed,
} from "@repo/core/test-utils/process-testing";
import { recordSessionEvents } from "@repo/core/test-utils/session-event-testing";
import {
  bootTaskCreation,
  createTaskInRepo,
  firstSessionIdOf,
  pickUpATask,
  realGitAndDisk,
  type TaskCreationBed,
} from "@repo/core/test-utils/task-creation-testing";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const TASK_ID = "0190a3c2-7b1e-7c00-8000-000000000018";

const TASK_OF_ORG = "0190a3c2-7b1e-7c00-8000-000000000019";

const THEIR_TASK = "0190a3c2-7b1e-7c00-8000-00000000001a";

const ORG = "0193f5a0-7c1e-7a00-8000-000000000001";

const OWNER = "0193f5a0-7c1e-7a00-8000-000000000002";

const AT = new Date("2026-11-14T10:00:00.000Z");

const ITEMS: readonly ItemRef[] = [
  { kind: "ignored-files", id: `${TASK_ID}:node_modules` },
  { kind: "run-code", id: TASK_ID },
  { kind: "uncommitted-files", id: TASK_ID },
  { kind: "archived-documents", id: TASK_ID },
  { kind: "session-events", id: `${TASK_ID}:2026-11` },
];

function git(cwd: string, ...args: string[]): string {
  const result = spawnSync("git", args, { cwd, env: GIT_ENV });
  if (result.status !== 0) {
    throw new Error(`git ${args.join(" ")} failed: ${String(result.stderr)}`);
  }
  return String(result.stdout).trimEnd();
}

const FOREIGN_TASK = "0190a3c2-7b1e-7c00-8000-0000000000ff";

describe("a removal by hand, from the kinds of the modules to this device's disk, git and database", () => {
  let bed: TaskCreationBed;
  let processes: RealProcessBed;
  let top: string;
  let repo: string;

  async function turnOff(): Promise<void> {
    await bed.module.get(TaskService).turnOff(TASK_ID);
  }

  async function idsOf({ kind }: ItemRef): Promise<string[]> {
    const listed = await deviceKindOf(bed.module, kind).list();
    return listed.map(({ id }) => id);
  }

  async function stored(): Promise<ItemRef[]> {
    const here: ItemRef[] = [];
    for (const item of ITEMS) {
      if ((await idsOf(item)).includes(item.id)) {
        here.push(item);
      }
    }
    return here;
  }

  async function placed(taskId = TASK_ID): Promise<string> {
    const worktrees = bed.module.get(WorktreeService);
    return vi.waitFor(async () => {
      const place = await worktrees.placeOf(taskId);
      if (place === null) {
        throw new Error("the worktree is not ready");
      }
      return place.path;
    });
  }

  beforeEach(async () => {
    top = await realpath(await mkdtemp(join(tmpdir(), "verdikt-by-hand-")));
    repo = join(top, "platform");
    git(top, "init", "--quiet", "--initial-branch=main", repo);
    await writeFile(join(repo, ".gitignore"), "node_modules/\n");
    git(repo, "add", "--all");
    git(repo, "commit", "--quiet", "-m", "first");
    processes = await bootRealProcessService();
    bed = await bootTaskCreation({
      imports: [CoreCheckpointModule],
      overrides: realGitAndDisk({
        processes: processes.service,
        path: GIT_ENV.PATH,
        keptDocuments: join(top, "archived-documents"),
        env: GIT_ENV,
      }),
    });
    await createTaskInRepo(bed, {
      taskId: TASK_ID,
      root: repo,
      originUrl: "https://example.invalid/platform.git",
    });
    const worktree = await placed();
    await mkdir(join(worktree, "node_modules"));
    await writeFile(join(worktree, "node_modules/a.js"), "a\n");
    await writeFile(join(worktree, "one.ts"), "one\n");
    await bed.module
      .get(CheckpointService)
      .takeBefore({ taskId: TASK_ID, runKey: "r1", seq: 0 });
    const head = git(worktree, "rev-parse", "HEAD");
    git(worktree, "update-ref", `refs/verdikt/archived/${TASK_ID}`, head);
    const kept = join(top, "archived-documents", TASK_ID);
    await mkdir(kept, { recursive: true });
    await writeFile(join(kept, "plan.md"), "the plan\n");
    await recordSessionEvents(bed.module, {
      sessionId: firstSessionIdOf(TASK_ID),
      count: 1,
      at: AT,
    });
  });

  afterEach(async () => {
    await bed.module.close();
    await processes.close();
    await rm(top, { recursive: true, force: true });
  });

  it("removes nothing of a task that is on", async () => {
    for (const { kind, id } of ITEMS) {
      await expect(
        removeFrom(bed.module, { kind, ids: [id] }),
      ).resolves.toEqual({ bytes: 0, count: 0 });
    }

    await expect(stored()).resolves.toEqual(ITEMS);
  });

  it.each(ITEMS)(
    "removes $kind of a task that is off, and no other kind",
    async (item) => {
      await turnOff();

      await expect(
        removeFrom(bed.module, { kind: item.kind, ids: [item.id] }),
      ).resolves.toMatchObject({ count: 1 });

      await expect(stored()).resolves.toEqual(
        ITEMS.filter(({ kind }) => kind !== item.kind),
      );
    },
  );

  it.each(ITEMS)("leaves $kind once the user keeps it", async (item) => {
    await turnOff();
    await pinIn(bed.module, item);

    await expect(
      removeFrom(bed.module, { kind: item.kind, ids: [item.id] }),
    ).resolves.toEqual({ bytes: 0, count: 0 });

    await expect(stored()).resolves.toEqual(ITEMS);
  });

  it("leaves in a shared repository the code of a task another Verdikt of this device holds", async () => {
    const theirs = [
      `refs/verdikt/checkpoints/${FOREIGN_TASK}/r1/0`,
      `refs/verdikt/archived/${FOREIGN_TASK}`,
    ];
    const head = git(repo, "rev-parse", "HEAD");
    for (const ref of theirs) {
      git(repo, "update-ref", ref, head);
    }
    const kinds = ["run-code", "uncommitted-files"] as const;
    const listed = (await measuredOverviewOf(bed.module)).kinds.filter(
      ({ kind }) => kind === "run-code" || kind === "uncommitted-files",
    );
    expect(listed.map(({ size }) => size?.count)).toEqual([2, 2]);

    for (const kind of kinds) {
      await expect(
        removeFrom(bed.module, { kind, ids: [FOREIGN_TASK] }),
      ).resolves.toEqual({ bytes: 0, count: 0 });
    }

    const left = git(
      repo,
      "for-each-ref",
      "--format=%(refname)",
      "refs/verdikt/",
    );
    expect(left.split("\n")).toEqual(expect.arrayContaining(theirs));
  });

  describe("by a custom rule", () => {
    let modules: string;

    async function isThereAfter(days: number): Promise<boolean> {
      bed.clock.advance(days * STORAGE_DAY_MS);
      await runStorageUpkeep(bed.module);
      return existsSync(modules);
    }

    beforeEach(async () => {
      modules = join(await placed(), "node_modules");
    });

    it("removes what it matches once the task is unused for its days", async () => {
      await turnOff();
      await removeUnusedModules(bed.module, "all");

      await expect(isThereAfter(0)).resolves.toBe(true);
      await expect(isThereAfter(8)).resolves.toBe(false);
    });

    it("leaves the path the user keeps", async () => {
      await turnOff();
      await pinIn(bed.module, {
        kind: "ignored-files",
        id: `${TASK_ID}:node_modules`,
      });
      await removeUnusedModules(bed.module, "all");

      await expect(isThereAfter(8)).resolves.toBe(true);
    });

    it("counts the days of a picked-up task from when it was last turned off", async () => {
      const { id } = await bed.addRepo({
        root: repo,
        originUrl: "https://example.invalid/platform.git",
      });
      await pickUpATask(bed, { taskId: THEIR_TASK, repoId: id });
      modules = join(await placed(THEIR_TASK), "node_modules");
      await mkdir(modules);
      await writeFile(join(modules, "a.js"), "a\n");
      await removeUnusedModules(bed.module, "all");
      bed.clock.advance(8 * STORAGE_DAY_MS);
      await bed.module.get(TaskService).turnOff(THEIR_TASK);

      await expect(isThereAfter(6)).resolves.toBe(true);
      await expect(isThereAfter(2)).resolves.toBe(false);
    });

    describe("for Personal tasks", () => {
      beforeEach(async () => {
        await bed.module
          .get(PreferenceService)
          .attachOrganisation({ orgId: ORG, owner: OWNER });
        await createTaskInRepo(bed, {
          taskId: TASK_OF_ORG,
          root: repo,
          originUrl: "https://example.invalid/platform.git",
          orgId: ORG,
        });
        modules = join(await placed(TASK_OF_ORG), "node_modules");
        await mkdir(modules);
        await writeFile(join(modules, "a.js"), "a\n");
        await bed.module.get(TaskService).turnOff(TASK_OF_ORG);
        await removeUnusedModules(bed.module, "personal");
        bed.clock.advance(8 * STORAGE_DAY_MS);
      });

      it.each(["organisationIdentities", "localIdentity"] as const)(
        "leaves the task of an organisation while %s cannot be read",
        async (name) => {
          await spoilPreference(bed.module, name);

          await expect(isThereAfter(0)).resolves.toBe(true);
        },
      );

      it("leaves the task of an organisation this device is no longer attached to", async () => {
        await bed.module.get(PreferenceService).detachOrganisation(ORG);

        await expect(isThereAfter(0)).resolves.toBe(true);
      });

      it("counts the days again from the change of owner", async () => {
        const preferences = bed.module.get(PreferenceService);
        await bed.module
          .get(TaskService)
          .leaveOrganisation(
            ORG,
            await preferences.localIdentity(bed.clock.now()),
          );

        await expect(isThereAfter(6)).resolves.toBe(true);
        await expect(isThereAfter(2)).resolves.toBe(false);
      });
    });
  });
});
