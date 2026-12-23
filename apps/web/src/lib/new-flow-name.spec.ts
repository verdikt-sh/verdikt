import type { FlowEntry, FlowGroup } from "@repo/sdk";
import { expect, it } from "vitest";

import { newFlowNameProblem } from "~/lib/new-flow-name";

const PROJECT = { level: "project", root: "/code/platform" } as const;

const GROUPS = [
  groupOf({ kind: "project", repoPath: "/code/platform", name: "ship" }),
  groupOf({ kind: "project", repoPath: "/code/widget", name: "publish" }),
  groupOf({ kind: "personal", repoPath: null, name: "tidy" }),
];

function groupOf({
  kind,
  repoPath,
  name,
}: Pick<FlowGroup, "kind" | "repoPath"> & { name: string }): FlowGroup {
  return {
    kind,
    repoPath,
    label: "",
    path: "",
    flows: [{ name } as FlowEntry],
  };
}

function problemOf(name: string, level: "project" | "personal") {
  return newFlowNameProblem({ ...PROJECT, level, name, groups: GROUPS });
}

it("takes a free name a file can have, and says nothing while it is empty", () => {
  for (const name of ["", "  ", "release-notes", "ship_2.fast"]) {
    expect(newFlowNameProblem({ ...PROJECT, name, groups: GROUPS })).toBeNull();
  }
});

it("refuses a name no flow file can have", () => {
  for (const name of [
    "release notes",
    "a/b",
    "acme:ship",
    ".hidden",
    "-ship",
    "x".repeat(65),
  ]) {
    expect(newFlowNameProblem({ ...PROJECT, name, groups: GROUPS })).toBe(
      "FLOW.NAME_REFUSED",
    );
  }
});

it("says a name is taken only where the flow would be saved", () => {
  expect(problemOf("ship", "project")).toBe("FLOW.NAME_TAKEN");
  expect(problemOf("ship", "personal")).toBeNull();
  expect(problemOf("tidy", "personal")).toBe("FLOW.NAME_TAKEN");
  expect(problemOf("tidy", "project")).toBeNull();
  expect(problemOf("publish", "project")).toBeNull();
});

it("leaves the host to check a name while the flows are not read", () => {
  expect(
    newFlowNameProblem({ ...PROJECT, name: "ship", groups: null }),
  ).toBeNull();
});
