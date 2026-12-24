import { expect, it } from "vitest";

import { nextText, nodeTitle, stepCountOf } from "~/lib/flow-node";

it("titles a skill step by its slash command, though its flow gives it an id, and any other step by its name", () => {
  expect(nodeTitle({ does: "plan", session: "new" })).toBe("/plan");
  expect(nodeTitle({ does: "test", session: null })).toBe("test");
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
