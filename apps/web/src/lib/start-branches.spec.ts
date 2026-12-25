import type { RepoBranch } from "@repo/sdk";
import { expect, it } from "vitest";

import { foundBranches } from "~/lib/start-branches";

function branch(name: string, given: Partial<RepoBranch> = {}): RepoBranch {
  return {
    ref: `refs/heads/${name}`,
    name,
    place: "local",
    isDefault: false,
    checkedOut: false,
    ...given,
  };
}

function names(branches: readonly RepoBranch[], typed: string): string[][] {
  return foundBranches(branches, typed).groups.map((group) =>
    group.branches.map(({ name }) => name),
  );
}

it("puts the remote first, and the one marked Default first in its place", () => {
  expect(
    names(
      [
        branch("try"),
        branch("origin/next", { place: "remote" }),
        branch("origin/main", { place: "remote", isDefault: true }),
      ],
      "",
    ),
  ).toEqual([["origin/main", "origin/next"], ["try"]]);
});

it("finds a branch by any part of its name, whatever the case", () => {
  expect(names([branch("fix/Login"), branch("try")], " login ")).toEqual([
    ["fix/Login"],
  ]);
  expect(names([branch("try")], "zzz")).toEqual([]);
});

it("shows the first branches of a very long list and counts the others, which typing still finds", () => {
  const many = Array.from({ length: 450 }, (_, at) =>
    branch(`b-${String(at)}`),
  );

  const all = foundBranches(many, "");
  expect(all.groups.flatMap((group) => group.branches)).toHaveLength(200);
  expect(all.hidden).toBe(250);
  expect(names(many, "b-449")).toEqual([["b-449"]]);
});
