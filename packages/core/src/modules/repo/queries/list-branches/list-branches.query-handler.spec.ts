import { RepoGoneException } from "@repo/core/modules/repo/domain/repo/repo.exceptions";
import { ListBranchesQuery } from "@repo/core/modules/repo/queries/list-branches/list-branches.query";
import {
  bootTaskCreation,
  type TaskCreationBed,
} from "@repo/core/test-utils/task-creation-testing";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

describe("ListBranchesQueryHandler", () => {
  let bed: TaskCreationBed;

  beforeEach(async () => {
    bed = await bootTaskCreation();
  });

  afterEach(async () => {
    await bed.module.close();
  });

  it("lists the branches of the remote, the default one first, then those of this device", async () => {
    const repo = await bed.addRepo({
      root: "/code/platform",
      current: "fix/typo",
      branches: ["main", "fix/typo"],
      remotes: { origin: ["feat/login", "main"] },
    });

    await expect(
      bed.queries.execute(new ListBranchesQuery({ repoId: repo.id })),
    ).resolves.toEqual({
      branches: [
        {
          ref: "refs/remotes/origin/main",
          name: "origin/main",
          place: "remote",
          isDefault: true,
          checkedOut: false,
        },
        {
          ref: "refs/remotes/origin/feat/login",
          name: "origin/feat/login",
          place: "remote",
          isDefault: false,
          checkedOut: false,
        },
        {
          ref: "refs/heads/main",
          name: "main",
          place: "local",
          isDefault: false,
          checkedOut: false,
        },
        {
          ref: "refs/heads/fix/typo",
          name: "fix/typo",
          place: "local",
          isDefault: false,
          checkedOut: true,
        },
      ],
    });
  });

  it("takes the branch checked out as the default of a repo with no remote", async () => {
    const repo = await bed.addRepo({
      root: "/code/notes",
      current: "main",
      branches: ["draft", "main"],
    });

    const { branches } = await bed.queries.execute(
      new ListBranchesQuery({ repoId: repo.id }),
    );

    expect(
      branches.map(({ name, isDefault, checkedOut }) => [
        name,
        isDefault,
        checkedOut,
      ]),
    ).toEqual([
      ["main", true, true],
      ["draft", false, false],
    ]);
  });

  it("refuses a repo that is gone", async () => {
    await expect(
      bed.queries.execute(
        new ListBranchesQuery({
          repoId: "0190a3c2-7b1e-7c00-8000-0000000000ff",
        }),
      ),
    ).rejects.toBeInstanceOf(RepoGoneException);
  });
});
