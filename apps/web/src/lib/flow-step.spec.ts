import { expect, it } from "vitest";

import {
  routesOf,
  runsInSession,
  skillStepName,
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

it("names a skill step by the id its flow gives it, and by its command when the id is the default one", () => {
  expect(skillStepName({ id: "draft", skill: "plan" })).toBe("draft");
  expect(skillStepName({ id: "plan-b", skill: "plan" })).toBe("plan-b");
  expect(skillStepName({ id: "plan", skill: "plan" })).toBe("/plan");
  expect(skillStepName({ id: "plan-2", skill: "plan", args: "x" })).toBe(
    "/plan x",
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
