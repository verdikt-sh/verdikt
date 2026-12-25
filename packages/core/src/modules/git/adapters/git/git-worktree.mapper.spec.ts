import {
  branchPlaceOf,
  entriesOf,
  filterOverridesOf,
  removalOf,
} from "@repo/core/modules/git/adapters/git/git-worktree.mapper";
import { describe, expect, it } from "vitest";

function porcelain(...records: string[][]): string {
  return records.map((fields) => `${fields.join("\0")}\0\0`).join("");
}

describe("entriesOf", () => {
  it("reads the main worktree first, then each linked one with its branch and lock", () => {
    const printed = porcelain(
      ["worktree /code/platform", "HEAD 1111", "branch refs/heads/main"],
      [
        "worktree /home/Verdikt/worktrees/platform/fix",
        "HEAD 2222",
        "branch refs/heads/ada/fix",
        "locked verdikt:7",
      ],
      [
        "worktree /home/Verdikt/worktrees/platform/probe",
        "HEAD 3333",
        "detached",
      ],
    );

    expect(entriesOf(printed)).toEqual([
      {
        path: "/code/platform",
        branch: "main",
        head: "1111",
        main: true,
        locked: null,
        prunable: false,
      },
      {
        path: "/home/Verdikt/worktrees/platform/fix",
        branch: "ada/fix",
        head: "2222",
        main: false,
        locked: "verdikt:7",
        prunable: false,
      },
      {
        path: "/home/Verdikt/worktrees/platform/probe",
        branch: null,
        head: "3333",
        main: false,
        locked: null,
        prunable: false,
      },
    ]);
  });

  it("keeps a path with a space and a line break whole", () => {
    const printed = porcelain(
      ["worktree /code/platform", "HEAD 1111", "branch refs/heads/main"],
      ["worktree /w/odd name\nhere", "HEAD 2222", "branch refs/heads/odd"],
    );

    expect(entriesOf(printed)?.[1]?.path).toBe("/w/odd name\nhere");
  });

  it("reads a lock without a reason as an empty reason, and a prunable entry", () => {
    const printed = porcelain(
      ["worktree /code/platform", "HEAD 1111", "branch refs/heads/main"],
      ["worktree /w/held", "HEAD 2222", "branch refs/heads/held", "locked"],
      [
        "worktree /w/gone",
        "HEAD 3333",
        "branch refs/heads/gone",
        "prunable gitdir file points to non-existent location",
      ],
    );

    expect(entriesOf(printed)?.slice(1)).toMatchObject([
      { path: "/w/held", locked: "", prunable: false },
      { path: "/w/gone", locked: null, prunable: true },
    ]);
  });

  it("reads no commit for a branch that has none yet", () => {
    const printed = porcelain(
      ["worktree /code/platform", "HEAD 1111", "branch refs/heads/main"],
      ["worktree /w/new", `HEAD ${"0".repeat(40)}`, "branch refs/heads/new"],
    );

    expect(entriesOf(printed)?.[1]).toMatchObject({
      branch: "new",
      head: null,
    });
  });

  it("reads a bare main repository", () => {
    expect(entriesOf(porcelain(["worktree /code/bare.git", "bare"]))).toEqual([
      {
        path: "/code/bare.git",
        branch: null,
        head: null,
        main: true,
        locked: null,
        prunable: false,
      },
    ]);
  });

  it.each([
    ["an empty output", ""],
    [
      "an output cut in the middle of a record",
      "worktree /code/platform\0HEAD 1111\0branch refs/heads/ma",
    ],
    [
      "an output cut between two fields",
      "worktree /code/platform\0HEAD 1111\0",
    ],
    ["a record without its path", "HEAD 1111\0branch refs/heads/main\0\0"],
  ])("says nothing for %s", (_why, printed) => {
    expect(entriesOf(printed)).toBeNull();
  });
});

describe("branchPlaceOf", () => {
  const remotes = ["origin", "fork"];

  it("finds a branch locally before any remote", () => {
    expect(
      branchPlaceOf({
        branch: "ada/fix",
        remotes,
        found: ["refs/remotes/origin/ada/fix", "refs/heads/ada/fix"],
      }),
    ).toBe("local");
  });

  it("finds a branch on exactly one remote, or on several", () => {
    expect(
      branchPlaceOf({
        branch: "ada/fix",
        remotes,
        found: ["refs/remotes/fork/ada/fix"],
      }),
    ).toBe("remote");
    expect(
      branchPlaceOf({
        branch: "ada/fix",
        remotes,
        found: ["refs/remotes/origin/ada/fix", "refs/remotes/fork/ada/fix"],
      }),
    ).toBe("ambiguous");
  });

  it("finds nothing when only a longer branch under the same name exists", () => {
    expect(
      branchPlaceOf({
        branch: "ada/fix",
        remotes,
        found: ["refs/heads/ada/fix/more", "refs/remotes/origin/ada/fix/more"],
      }),
    ).toBeNull();
  });
});

describe("removalOf", () => {
  it.each([
    [
      "fatal: '/w/fix' contains modified or untracked files, use --force to delete it",
      "dirty",
    ],
    [
      "fatal: cannot remove a locked working tree, lock reason: verdikt:7\nuse 'remove -f -f' to override or unlock first",
      "locked",
    ],
    ["fatal: '/w/nowhere' is not a working tree", "not-registered"],
    ["fatal: '/code/platform' is a main working tree", "failed"],
    ["error: failed to delete '/w/fix': Permission denied", "failed"],
    ["fatal: some message no git printed yet", "failed"],
    ["", "failed"],
  ] as const)("reads %j as %s", (stderr, removal) => {
    expect(removalOf(stderr)).toBe(removal);
  });
});

describe("filterOverridesOf", () => {
  it("empties every filter driver once, whatever settings it has", () => {
    const printed =
      "filter.lfs.clean\0filter.lfs.smudge\0filter.lfs.process\0filter.lfs.required\0filter.my.dotted.clean\0";

    expect(filterOverridesOf(printed)).toEqual([
      "-c",
      "filter.lfs.clean=",
      "-c",
      "filter.lfs.smudge=",
      "-c",
      "filter.lfs.process=",
      "-c",
      "filter.lfs.required=false",
      "-c",
      "filter.my.dotted.clean=",
      "-c",
      "filter.my.dotted.smudge=",
      "-c",
      "filter.my.dotted.process=",
      "-c",
      "filter.my.dotted.required=false",
    ]);
  });

  it("adds nothing when the repository has no filter", () => {
    expect(filterOverridesOf("")).toEqual([]);
  });

  it("skips a name with no driver in it", () => {
    expect(filterOverridesOf("filter.clean\0")).toEqual([]);
  });
});
