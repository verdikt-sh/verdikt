import type {
  AskStep,
  SkillStep,
} from "@repo/core/modules/flow/domain/flow/flow.types";
import type { FlowStep } from "@repo/core/modules/flow/domain/flow/sub-flow.types";
import type { FlowWorkflowStep } from "@repo/core/modules/flow/domain/flow/workflow-step.types";
import { LaunchAskDomainService } from "@repo/core/modules/flow/domain/services/launch-ask/launch-ask.domain-service";
import { StepSuspensionDomainService } from "@repo/core/modules/flow/domain/services/step-suspension/step-suspension.domain-service";
import { describe, expect, it } from "vitest";

const asks = new LaunchAskDomainService(new StepSuspensionDomainService());

function workflow(args: string | null): FlowWorkflowStep {
  return {
    kind: "workflow",
    id: null,
    workflow: "review",
    args,
    agent: null,
    model: null,
    effort: null,
    foreach: null,
    place: null,
    route: null,
  };
}

function subFlow(argument: string | null): FlowStep {
  return {
    kind: "flow",
    id: null,
    flow: "check",
    argument,
    foreach: null,
    place: null,
    route: null,
  };
}

function question(): AskStep {
  return {
    kind: "ask",
    id: null,
    question: "Send it?",
    fields: [],
    notify: null,
    place: null,
    route: null,
  };
}

function skill(more: Partial<SkillStep> = {}): SkillStep {
  return {
    kind: "skill",
    id: null,
    skill: "research",
    args: null,
    transition: "waits",
    model: null,
    effort: null,
    session: "new",
    foreach: null,
    outputs: null,
    confirm: false,
    mcp: [],
    tools: [],
    agent: null,
    notify: null,
    place: null,
    route: null,
    keep: null,
    state: [],
    budget: null,
    workspace: "shared",
    ...more,
  };
}

const TO_THE_END = {
  answer: null,
  next: { kind: "jump", to: { kind: "end" } },
  max: null,
  place: null,
} as const;

describe("LaunchAskDomainService", () => {
  it("asks for nothing when the flow declares no input and no step takes the launch text", () => {
    expect(asks.askOf({ inputs: [], steps: [workflow(null)] })).toBe("nothing");
    expect(asks.askOf({ inputs: [], steps: [subFlow("the login")] })).toBe(
      "nothing",
    );
  });

  it("asks for the launch text when a sub-flow step is given no argument", () => {
    expect(asks.askOf({ inputs: [], steps: [subFlow(null)] })).toBe("text");
  });

  it("asks for the launch text when a workflow step names it in its args, and not for other args", () => {
    expect(asks.takesText(workflow("review $ARGUMENTS"))).toBe(true);
    expect(asks.takesText(workflow("review the login"))).toBe(false);
  });

  it("asks for the inputs, never for the launch text, once the flow declares one", () => {
    const issue = {
      name: "issue",
      types: ["text" as const],
      required: true,
      default: null,
      label: null,
      description: null,
      options: [],
      many: false,
      min: null,
      max: null,
      suggest: null,
      strict: false,
      secret: false,
    };

    expect(asks.askOf({ inputs: [issue], steps: [subFlow(null)] })).toBe(
      "inputs",
    );
  });

  it("gives the first step that waits for the user, counted from one", () => {
    expect(
      asks.firstAskIn({ steps: [workflow(null), subFlow(null)] }),
    ).toBeNull();
    expect(asks.firstAskIn({ steps: [workflow(null), question()] })).toBe(2);
  });

  it("waits for nobody at a skill that ends the flow, only at one with a step after it", () => {
    expect(asks.firstAskIn({ steps: [skill()] })).toBeNull();
    expect(asks.firstAskIn({ steps: [workflow(null), skill()] })).toBeNull();
    expect(
      asks.firstAskIn({
        steps: [skill({ route: TO_THE_END }), workflow(null)],
      }),
    ).toBeNull();
    expect(asks.firstAskIn({ steps: [skill(), workflow(null)] })).toBe(1);
  });

  it("still waits at a last skill that asks for a yes, or plays once per item", () => {
    expect(asks.firstAskIn({ steps: [skill({ confirm: true })] })).toBe(1);
    expect(asks.firstAskIn({ steps: [skill({ foreach: "files" })] })).toBe(1);
  });
});
