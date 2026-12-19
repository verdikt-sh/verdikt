import { StepOrderVO } from "@repo/core/modules/flow/domain/step-order/step-order.vo";
import { describe, expect, it } from "vitest";

const order = new StepOrderVO({ ids: ["research", "build", "review"] });

describe("StepOrderVO", () => {
  it("goes from a step with no route to the step below it, and from the last one to the end", () => {
    expect(order.edgesFrom(0, null)).toEqual([{ answer: null, to: "build" }]);
    expect(order.edgesFrom(2, null)).toEqual([{ answer: null, to: null }]);
  });

  it("follows a jump, and each answer of a table to its step or the end", () => {
    expect(
      order.edgesFrom(2, {
        answer: null,
        max: null,
        next: { kind: "jump", to: { kind: "step", id: "research" } },
      }),
    ).toEqual([{ answer: null, to: "research" }]);
    expect(
      order.edgesFrom(2, {
        answer: { step: "review", key: "outcome" },
        max: 3,
        next: {
          kind: "table",
          edges: [
            { answer: "ok", to: { kind: "end" } },
            { answer: "failed", to: { kind: "step", id: "build" } },
          ],
        },
      }),
    ).toEqual([
      { answer: "ok", to: null },
      { answer: "failed", to: "build" },
    ]);
  });
});
