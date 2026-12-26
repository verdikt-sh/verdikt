import type { FlowEntry, FlowGroup } from "@repo/sdk";
import { expect, it } from "vitest";

import { flowsOfPlace, newFlowNameProblem } from "~/lib/new-flow-name";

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
    baseRefMissing: false,
    flows: [{ name } as FlowEntry],
  };
}

function problemOf(name: string, level: "project" | "personal") {
  return newFlowNameProblem(name, flowsOfPlace(GROUPS, { ...PROJECT, level }));
}

it("takes a free name a file can have, and says nothing while it is empty", () => {
  for (const name of ["", "  ", "release-notes", "ship_2.fast"]) {
    expect(problemOf(name, "project")).toBeNull();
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
    expect(problemOf(name, "project")).toBe("FLOW.NAME_REFUSED");
  }
});

it("says a name is taken only where the flow would be saved", () => {
  expect(problemOf("ship", "project")).toBe("FLOW.NAME_TAKEN");
  expect(problemOf("ship", "personal")).toBeNull();
  expect(problemOf("tidy", "personal")).toBe("FLOW.NAME_TAKEN");
  expect(problemOf("Ship", "project")).toBe("FLOW.NAME_TAKEN");
  expect(problemOf("tidy", "project")).toBeNull();
  expect(problemOf("publish", "project")).toBeNull();
});

it("leaves the host to check a name while the flows are not read", () => {
  expect(newFlowNameProblem("ship", flowsOfPlace(null, PROJECT))).toBeNull();
});

it("gives the flows of the place alone, and none where nothing is written", () => {
  expect(flowsOfPlace(GROUPS, PROJECT).map(({ name }) => name)).toEqual([
    "ship",
  ]);
  expect(
    flowsOfPlace(GROUPS, { level: "personal", root: null }).map(
      ({ name }) => name,
    ),
  ).toEqual(["tidy"]);
  expect(
    flowsOfPlace(GROUPS, { level: "project", root: "/code/empty" }),
  ).toEqual([]);
});
