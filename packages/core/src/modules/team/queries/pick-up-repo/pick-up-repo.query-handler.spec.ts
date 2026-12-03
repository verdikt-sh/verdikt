import { mkdtemp, realpath, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { PickUpRepoQuery } from "@repo/core/modules/team/queries/pick-up-repo/pick-up-repo.query";
import {
  bootTeam,
  connectTeam,
  pullTheirs,
  type TeamBed,
  theirTask,
  theirTaskId,
} from "@repo/core/test-utils/team-testing";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

describe("PickUpRepoQuery", () => {
  let directory: string;
  let bed: TeamBed;

  beforeEach(async () => {
    directory = await realpath(
      await mkdtemp(join(tmpdir(), "verdikt-pick-up-repo-")),
    );
    bed = await bootTeam({ directory });
    await connectTeam(bed);
  });

  afterEach(async () => {
    await bed.module.close();
    await rm(directory, { recursive: true, force: true });
  });

  function repoOf(taskId = theirTaskId(1)) {
    return bed.queries.execute(new PickUpRepoQuery({ taskId }));
  }

  it("gives the repository on this device that matches the task's remote, before one that only shares its name", async () => {
    await bed.addRepo({ root: "/code/verdikt", originUrl: null });
    const byRemote = await bed.addRepo({
      root: "/code/platform",
      originUrl: "git@github.com:verdikt-sh/verdikt.git",
    });
    await pullTheirs(bed, {
      tasks: [theirTask(1, { repoRemote: "github.com/verdikt-sh/verdikt" })],
    });

    await expect(repoOf()).resolves.toEqual({
      repo: { id: byRemote.id, name: "platform" },
    });
  });

  it("gives the repository that matches the task's name when no remote does", async () => {
    const repo = await bed.addRepo({ root: "/code/verdikt", originUrl: null });
    await pullTheirs(bed, { tasks: [theirTask(1)] });

    await expect(repoOf()).resolves.toEqual({
      repo: { id: repo.id, name: "verdikt" },
    });
  });

  it("gives no repository when none on this device matches the task", async () => {
    await bed.addRepo({ root: "/code/platform", originUrl: null });
    await pullTheirs(bed, { tasks: [theirTask(1)] });

    await expect(repoOf()).resolves.toEqual({ repo: null });
  });

  it("gives no repository for a task no longer on this device", async () => {
    await bed.addRepo({ root: "/code/verdikt", originUrl: null });

    await expect(repoOf(theirTaskId(9))).resolves.toEqual({ repo: null });
  });
});
