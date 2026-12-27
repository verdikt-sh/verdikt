import type { SkillStep } from "@repo/core/modules/flow/domain/flow/flow.types";
import type { FlowStep } from "@repo/core/modules/flow/domain/flow/sub-flow.types";
import { SkillStepDomainService } from "@repo/core/modules/flow/domain/services/skill-step/skill-step.domain-service";
import { StepAgentDomainService } from "@repo/core/modules/flow/domain/services/step-agent/step-agent.domain-service";
import { describe, expect, it } from "vitest";

const skillSteps = new SkillStepDomainService(new StepAgentDomainService());

const final: FlowStep = {
  kind: "flow",
  id: null,
  flow: "final",
  argument: null,
  foreach: null,
  place: null,
  route: null,
};

const reuse: SkillStep = {
  kind: "skill",
  notify: null,
  confirm: false,
  mcp: [],
  tools: [],
  agent: null,
  foreach: null,
  keep: null,
  state: [],
  budget: null,
  workspace: "shared",
  id: null,
  skill: "review",
  args: null,
  transition: "waits",
  model: null,
  effort: null,
  session: "reuse",
  outputs: null,
  place: null,
  route: null,
};

describe("SkillStepDomainService", () => {
  it("refuses a step that goes on from the conversation of the step before when that step runs a flow", () => {
    expect(
      skillSteps.sessionProblem({
        steps: [final, reuse],
        before: [new Set(), new Set([0])],
      })?.reason,
    ).toBe(
      "Step 2 has session: reuse, but step 1, a flow: step, may run right before it and has no conversation.",
    );
  });
});
