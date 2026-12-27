import type { ChangedStep, FlowComparison } from "@repo/sdk";
import { expect, it } from "vitest";

import { countLineOf, isDimmed } from "~/lib/flow-change";

function comparisonOf(count: FlowComparison["count"]): FlowComparison {
  return { steps: [], count };
}

function stepOf(change: ChangedStep["change"], linkChanged: boolean) {
  return {
    id: "plan",
    kind: "skill",
    next: [],
    skill: "plan",
    args: null,
    description: null,
    transition: "waits",
    model: null,
    effort: null,
    problem: null,
    place: null,
    takesLaunchText: false,
    with: null,
    arguments: null,
    tools: [],
    confirm: false,
    change,
    linkChanged,
    diff: { added: 0, removed: 0, lines: [] },
  } satisfies ChangedStep;
}

it("counts the steps added, removed and changed, then the links, naming steps once", () => {
  expect(
    countLineOf(
      comparisonOf({ added: 0, changed: 1, removed: 1, linksChanged: 1 }),
    ),
  ).toBe("1 step removed · 1 changed · 1 link changed");
  expect(
    countLineOf(
      comparisonOf({ added: 2, changed: 3, removed: 0, linksChanged: 2 }),
    ),
  ).toBe("2 steps added · 3 changed · 2 links changed");
});

it("says there is no change when nothing differs", () => {
  expect(
    countLineOf(
      comparisonOf({ added: 0, changed: 0, removed: 0, linksChanged: 0 }),
    ),
  ).toBe("No change");
});

it("dims only a step that kept its fields and its links", () => {
  expect(isDimmed(stepOf("same", false))).toBe(true);
  expect(isDimmed(stepOf("same", true))).toBe(false);
  expect(isDimmed(stepOf("added", false))).toBe(false);
});
