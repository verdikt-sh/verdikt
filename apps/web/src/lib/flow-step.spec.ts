import { expect, it } from "vitest";

import { runsInSession, skillStepName } from "~/lib/flow-step";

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
