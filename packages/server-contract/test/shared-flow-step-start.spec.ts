import { describe, expect, it } from "vitest";

import {
  isPersonalFlowStepStart,
  sharedFlowStepStartSchema,
} from "../src/shared-flow-step-start.js";

const START = {
  id: "0193a0c2-7b1e-7c3a-9f00-000000000002",
  at: "2026-12-06T09:40:00.000Z",
  flow: "ship",
  flowLevel: "organisation",
  run: "0193a0c2-7b1e-7c3a-9f00-000000000003",
  task: "task-1",
  step: 2,
  steps: 3,
  repo: "verdikt",
};

describe("sharedFlowStepStartSchema", () => {
  it("takes a flow step start of a flow, and a level it does not know yet", () => {
    expect(sharedFlowStepStartSchema.parse(START)).toEqual(START);
    expect(
      sharedFlowStepStartSchema.parse({ ...START, flowLevel: "team" }),
    ).toEqual({ ...START, flowLevel: "team" });
  });

  it.each([
    { kind: "a flow of no step", start: { ...START, steps: 0 } },
    { kind: "a negative step", start: { ...START, step: -1 } },
  ])("refuses $kind", ({ start }) => {
    expect(sharedFlowStepStartSchema.safeParse(start).success).toBe(false);
  });

  it("says a flow step start of a personal flow is personal", () => {
    expect(isPersonalFlowStepStart(START)).toBe(false);
    expect(isPersonalFlowStepStart({ flowLevel: "personal" })).toBe(true);
  });
});
