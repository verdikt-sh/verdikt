import { expect, it } from "vitest";

import { runsInSession, runStepTitleOf, stepTitleOf } from "~/lib/flow-step";

it("tells the steps that run in an agent session, a skill or a workflow, from the others", () => {
  const kinds = ["skill", "workflow", "script", "ask", "choose", "flow"];

  expect(kinds.filter((kind) => runsInSession({ kind }))).toEqual([
    "skill",
    "workflow",
  ]);
});

it("names a skill step by its command before and during a run, though its flow gives it an id", () => {
  const step = { kind: "skill", id: "draft", skill: "plan" } as const;

  expect(stepTitleOf(step)).toBe("/plan");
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
