import { expect, it } from "vitest";

import { filteredFlows, flowsFromOf, offeredFrom } from "~/lib/flows-from";

it("reads where a flow lives from its id", () => {
  expect(flowsFromOf("project:/code/platform:ship")).toBe("repository");
  expect(flowsFromOf("personal::ship")).toBe("personal");
  expect(flowsFromOf("organisation::ship")).toBe("organisation");
  expect(flowsFromOf("none")).toBeNull();
  expect(flowsFromOf("")).toBeNull();
});

it("offers the flows of one source that can start", () => {
  const flows = [
    { name: "a", level: "project", launchable: true },
    { name: "b", level: "project", launchable: false },
    { name: "c", level: "personal", launchable: true },
  ] as const;

  expect(offeredFrom(flows, "repository").map(({ name }) => name)).toEqual([
    "a",
  ]);
  expect(offeredFrom(flows, "personal").map(({ name }) => name)).toEqual(["c"]);
});

it("puts the names that match before the descriptions, with or without the slash", () => {
  const flows = [
    { name: "plan", description: "Before you ship" },
    { name: "reship", description: null },
    { name: "ship", description: null },
    { name: "review", description: null },
  ];

  expect(filteredFlows(flows, "ship").map(({ name }) => name)).toEqual([
    "ship",
    "reship",
    "plan",
  ]);
  expect(filteredFlows(flows, "/ship").map(({ name }) => name)).toEqual([
    "ship",
    "reship",
  ]);
});
