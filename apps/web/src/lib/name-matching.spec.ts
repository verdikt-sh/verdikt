import { describe, expect, it } from "vitest";

import { matching } from "~/lib/name-matching";

const SKILLS = [
  { name: "code-review", description: null },
  { name: "create-plan", description: null },
  { name: "research-codebase", description: null },
  { name: "tdd", description: null },
];

describe("matching", () => {
  it("lists every skill, in the host's order, when nothing is typed", () => {
    expect(matching(SKILLS, "").map((skill) => skill.name)).toEqual([
      "code-review",
      "create-plan",
      "research-codebase",
      "tdd",
    ]);
  });

  it("keeps the skills that hold what was typed, whatever its case, those that start with it first", () => {
    expect(matching(SKILLS, "RE").map((skill) => skill.name)).toEqual([
      "research-codebase",
      "code-review",
      "create-plan",
    ]);
  });

  it("keeps the host's order within each group, without sorting again", () => {
    const unsorted = [
      { name: "tdd-b", description: null },
      { name: "x-tdd", description: null },
      { name: "tdd-a", description: null },
      { name: "a-tdd", description: null },
    ];

    expect(matching(unsorted, "tdd").map((skill) => skill.name)).toEqual([
      "tdd-b",
      "tdd-a",
      "x-tdd",
      "a-tdd",
    ]);
  });

  it("finds nothing when no name holds what was typed", () => {
    expect(matching(SKILLS, "deploy")).toEqual([]);
  });
});
