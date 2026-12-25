import { ChooseStartBranchCommand } from "@repo/core/modules/repo/commands/choose-start-branch/choose-start-branch.command";
import {
  BranchGoneException,
  RepoGoneException,
} from "@repo/core/modules/repo/domain/repo/repo.exceptions";
import { ListReposQuery } from "@repo/core/modules/repo/queries/list-repos/list-repos.query";
import {
  bootTaskCreation,
  type TaskCreationBed,
} from "@repo/core/test-utils/task-creation-testing";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

const ROOT = "/code/platform";
const FEATURE = "refs/remotes/origin/feat/login";

describe("ChooseStartBranchCommandHandler", () => {
  let bed: TaskCreationBed;
  let repoId: string;

  beforeEach(async () => {
    bed = await bootTaskCreation();
    const repo = await bed.addRepo({
      root: ROOT,
      branches: ["main", "fix/typo"],
      remotes: { origin: ["main", "feat/login"] },
    });
    repoId = repo.id;
  });

  afterEach(async () => {
    await bed.module.close();
  });

  const choose = (ref: string): Promise<void> =>
    bed.commands.execute(new ChooseStartBranchCommand({ repoId, ref }));

  const chosen = async () =>
    (await bed.queries.execute(new ListReposQuery())).repos.map(
      ({ name, startBranch }) => ({ name, startBranch }),
    );

  it("starts from the default branch until another is chosen", async () => {
    await expect(chosen()).resolves.toEqual([
      { name: "platform", startBranch: null },
    ]);
  });

  it("keeps the branch chosen for this repo alone", async () => {
    await bed.addRepo({ root: "/code/widget" });

    await choose(FEATURE);

    await expect(chosen()).resolves.toEqual([
      {
        name: "platform",
        startBranch: { ref: FEATURE, name: "origin/feat/login" },
      },
      { name: "widget", startBranch: null },
    ]);
  });

  it("goes back to the default branch, which it then follows wherever it moves", async () => {
    await choose("refs/heads/fix/typo");

    await choose("refs/remotes/origin/main");

    await expect(chosen()).resolves.toEqual([
      { name: "platform", startBranch: null },
    ]);
  });

  it("takes the branch checked out as the default of a repo with no remote", async () => {
    const local = await bed.addRepo({
      root: "/code/notes",
      branches: ["main", "draft"],
    });

    await bed.commands.execute(
      new ChooseStartBranchCommand({
        repoId: local.id,
        ref: "refs/heads/main",
      }),
    );

    expect((await chosen())[0]).toEqual({ name: "notes", startBranch: null });
  });

  it("refuses a branch that is gone, and keeps the choice before it", async () => {
    await choose(FEATURE);

    await expect(
      choose("refs/remotes/origin/feat/gone"),
    ).rejects.toBeInstanceOf(BranchGoneException);

    expect((await chosen())[0]?.startBranch?.ref).toBe(FEATURE);
  });

  it("refuses a repo that is gone", async () => {
    await expect(
      bed.commands.execute(
        new ChooseStartBranchCommand({
          repoId: "0190a3c2-7b1e-7c00-8000-0000000000ff",
          ref: FEATURE,
        }),
      ),
    ).rejects.toBeInstanceOf(RepoGoneException);
  });
});
