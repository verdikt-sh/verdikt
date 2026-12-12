import { describe, expect, it } from "vitest";

import { sharedSkillUseSchema } from "../src/shared-skill-use.js";

const USE = {
  id: "0193a0c2-7b1e-7c3a-9f00-000000000001",
  at: "2026-12-06T09:30:00.000Z",
  skill: "review-pr",
  level: "project",
  caller: "flow",
  flow: "ship",
  flowLevel: "organisation",
  flowRun: "run-1",
  flowStep: 2,
  repo: "verdikt",
  task: "task-1",
  session: "session-1",
  conversation: null,
  model: null,
  effort: null,
};

const schemaBefore = sharedSkillUseSchema.omit({ flowSteps: true });

describe("sharedSkillUseSchema", () => {
  it("takes the number of steps of the flow, and a use that does not say it", () => {
    expect(sharedSkillUseSchema.parse({ ...USE, flowSteps: 3 })).toEqual({
      ...USE,
      flowSteps: 3,
    });
    expect(sharedSkillUseSchema.parse(USE)).toEqual(USE);
    expect(sharedSkillUseSchema.parse({ ...USE, flowSteps: null })).toEqual({
      ...USE,
      flowSteps: null,
    });
  });

  it("refuses a flow of no step", () => {
    expect(
      sharedSkillUseSchema.safeParse({ ...USE, flowSteps: 0 }).success,
    ).toBe(false);
  });

  it("leaves a server that knows nothing of the steps able to take the use", () => {
    expect(schemaBefore.parse({ ...USE, flowSteps: 3 })).toEqual(USE);
  });
});
