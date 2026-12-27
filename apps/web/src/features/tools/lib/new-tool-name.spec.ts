import { describe, expect, it } from "vitest";

import { newToolNameProblem } from "~/features/tools/lib/new-tool-name";

describe("newToolNameProblem", () => {
  it.each([
    ["", null],
    ["clients/add", null],
    [" clients/eu/add ", null],
    ["news/today", null],
    ["clients", "TOOL.NAME_REFUSED"],
    ["Clients/Add", "TOOL.NAME_REFUSED"],
    ["clients/add client", "TOOL.NAME_REFUSED"],
    ["clients/_api", "TOOL.NAME_REFUSED"],
    ["new/client", "TOOL.NAME_REFUSED"],
    ["edit/client", "TOOL.NAME_REFUSED"],
    [`clients/${"a".repeat(57)}`, "TOOL.NAME_REFUSED"],
    ["clients/search", "TOOL.NAME_TAKEN"],
  ])("says what is wrong with %j", (typed, problem) => {
    expect(newToolNameProblem(typed, [{ name: "clients/Search" }])).toBe(
      problem,
    );
  });
});
