import { expect, it } from "vitest";

import {
  routesOf,
  runsInSession,
  runStepTitleOf,
  stepNameOf,
  stepSubjectOf,
  withShownReferences,
} from "~/lib/flow-step";

it("tells the steps that run in an agent session, a skill or a workflow, from the others", () => {
  const kinds = ["skill", "workflow", "script", "ask", "choose", "flow"];

  expect(kinds.filter((kind) => runsInSession({ kind }))).toEqual([
    "skill",
    "workflow",
  ]);
});

it("names a skill step by its command before and during a run, though its flow gives it an id", () => {
  const step = { kind: "skill", id: "draft", skill: "plan" } as const;

  expect(stepNameOf(step)).toBe("/plan");
  expect(
    runStepTitleOf({
      ...step,
      version: null,
      args: null,
      prompt: "/plan",
      transition: "waits",
      status: null,
      round: 0,
    }),
  ).toBe("/plan");
});

it("says a step whose skill an input picks runs the skill you pick", () => {
  const step = {
    kind: "skill",
    id: "run",
    skill: "${{ inputs.skill }}",
  } as const;

  expect(stepNameOf(step)).toBe("Skill you pick");
  expect(stepNameOf({ ...step, skill: "${{ foreach.skill }}" })).toBe(
    "/${{ foreach.skill }}",
  );
});

it("shows what a prompt takes in place of its references", () => {
  expect(
    withShownReferences("${{ inputs.goal }} on ${{ inputs.branch }}"),
  ).toBe("‹goal› on ‹branch›");
  expect(withShownReferences("Fix $ARGUMENTS")).toBe("Fix ‹what you type›");
});

it("names where each answer of a step goes, and nothing for a step that only goes on", () => {
  expect(
    routesOf({
      next: [
        { answer: "yes", to: "push" },
        { answer: "no", to: null },
      ],
    }),
  ).toBe("yes → push, no → the end");
  expect(routesOf({ next: [{ answer: null, to: "push" }] })).toBeNull();
});

it.each([
  [
    { id: "fix", kind: "skill", skill: "fix", args: "$ARGUMENTS" },
    "/fix",
    "$ARGUMENTS",
  ],
  [
    { id: "fix", kind: "skill", skill: "fix", args: null },
    "/fix",
    "Fixes a bug",
  ],
  [
    { id: "check", kind: "script", skill: "./check.sh", args: null },
    "check",
    "./check.sh",
  ],
  [{ id: "review", kind: "ask", skill: "ask", args: null }, "ask", "review"],
] as const)(
  "names the step %o and says what it is about",
  (step, name, subject) => {
    const named = { ...step, description: "Fixes a bug" };

    expect(stepNameOf(named)).toBe(name);
    expect(stepSubjectOf(named)).toBe(subject);
  },
);
