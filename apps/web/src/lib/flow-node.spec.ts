import { expect, it } from "vitest";

import { nextText, nodeTitle, stepCountOf } from "~/lib/flow-node";

it("titles a skill step by its slash command, or the id its flow gives it, and any other step by its name", () => {
  expect(nodeTitle({ id: "plan", does: "plan", session: "new" })).toBe("/plan");
  expect(nodeTitle({ id: "draft", does: "plan", session: "new" })).toBe(
    "draft",
  );
  expect(nodeTitle({ id: "test", does: "test", session: null })).toBe("test");
});

it("says where a step goes, on which answer, and which way the run took", () => {
  expect(
    nextText([
      { answer: "pass", to: "ship", taken: false },
      { answer: "fail", to: "test", taken: true },
    ]),
  ).toBe("Goes to ship on pass, to test on fail (taken)");
  expect(nextText([{ answer: null, to: null, taken: false }])).toBe(
    "Goes to the end",
  );
});

it("counts the steps of a flow", () => {
  expect(stepCountOf(1)).toBe("1 step");
  expect(stepCountOf(1200)).toBe("1,200 steps");
});
