import type {
  Flow,
  FlowDefinition,
  NewFlowLevel,
  Step,
} from "@repo/core/modules/flow/domain/flow/flow.types";
import type { FlowStep } from "@repo/core/modules/flow/domain/flow/sub-flow.types";
import { FlowJoinDomainService } from "@repo/core/modules/flow/domain/services/flow-join/flow-join.domain-service";
import { FlowLabelDomainService } from "@repo/core/modules/flow/domain/services/flow-label/flow-label.domain-service";
import { FlowReferenceDomainService } from "@repo/core/modules/flow/domain/services/flow-reference/flow-reference.domain-service";
import { FlowResolutionDomainService } from "@repo/core/modules/flow/domain/services/flow-resolution/flow-resolution.domain-service";
import { FlowRouteDomainService } from "@repo/core/modules/flow/domain/services/flow-route/flow-route.domain-service";
import { ForkNestingDomainService } from "@repo/core/modules/flow/domain/services/fork-nesting/fork-nesting.domain-service";
import { FrozenStepDomainService } from "@repo/core/modules/flow/domain/services/frozen-step/frozen-step.domain-service";
import { ItemOverrideDomainService } from "@repo/core/modules/flow/domain/services/item-override/item-override.domain-service";
import { LocalCopyDomainService } from "@repo/core/modules/flow/domain/services/local-copy/local-copy.domain-service";
import { SkillStepDomainService } from "@repo/core/modules/flow/domain/services/skill-step/skill-step.domain-service";
import { StepAgentDomainService } from "@repo/core/modules/flow/domain/services/step-agent/step-agent.domain-service";
import { StepIdDomainService } from "@repo/core/modules/flow/domain/services/step-id/step-id.domain-service";
import { SubFlowDomainService } from "@repo/core/modules/flow/domain/services/sub-flow/sub-flow.domain-service";
import { ToolStepDomainService } from "@repo/core/modules/flow/domain/services/tool-step/tool-step.domain-service";
import { VariantStepDomainService } from "@repo/core/modules/flow/domain/services/variant-step/variant-step.domain-service";
import { WorkflowStepDomainService } from "@repo/core/modules/flow/domain/services/workflow-step/workflow-step.domain-service";
import { describe, expect, it } from "vitest";

const subFlows = new SubFlowDomainService(new FlowReferenceDomainService());

const resolution = new FlowResolutionDomainService(
  new StepIdDomainService(),
  new FlowReferenceDomainService(),
  new FlowRouteDomainService(),
  new LocalCopyDomainService(
    new WorkflowStepDomainService(
      new StepAgentDomainService(),
      new FrozenStepDomainService(),
    ),
    new FlowReferenceDomainService(),
    new ItemOverrideDomainService(
      new FlowReferenceDomainService(),
      new VariantStepDomainService(),
      new StepAgentDomainService(),
    ),
  ),
  new SkillStepDomainService(new StepAgentDomainService()),
  new FlowJoinDomainService(),
  new ForkNestingDomainService(),
  new WorkflowStepDomainService(
    new StepAgentDomainService(),
    new FrozenStepDomainService(),
  ),
  new ToolStepDomainService(
    new FlowReferenceDomainService(),
    new FrozenStepDomainService(),
  ),
  new FlowLabelDomainService(new FlowReferenceDomainService()),
);

function runStep(path: string): Step {
  return {
    kind: "script",
    id: null,
    path,
    timeoutMs: 600_000,
    outputs: null,
    secrets: [],
    foreach: null,
    keep: null,
    state: [],
    budget: null,
    workspace: "shared",
    confirm: false,
    notify: null,
    place: null,
    route: null,
  };
}

function flowStep(flow: string): FlowStep {
  return {
    kind: "flow",
    id: null,
    flow,
    argument: null,
    foreach: null,
    place: null,
    route: null,
  };
}

function flowOf(
  name: string,
  {
    steps,
    level = "project",
    description = null,
  }: {
    steps: Step[];
    level?: NewFlowLevel;
    description?: string | null;
  },
): Flow {
  const definition: FlowDefinition = {
    version: 1,
    labels: [],
    description,
    title: null,
    model: null,
    effort: null,
    permissions: null,
    keep: null,
    onCheckout: false,
    trustTools: null,
    inputs: [],
    requires: [],
    places: { steps: null, ids: [], references: [] },
    steps,
  };
  return {
    ref: {
      level,
      repoPath: level === "personal" ? null : "/code/platform",
      name,
    },
    file: `${name}.yaml`,
    definition,
    problem: null,
    draft: false,
  };
}

const ship = flowOf("ship", {
  steps: [runStep("build.sh"), flowStep("final")],
});

describe("SubFlowDomainService", () => {
  it("finds no problem when the flow a step runs is offered and runs no flow", () => {
    const final = flowOf("final", { steps: [runStep("tag.sh")] });

    expect(subFlows.problemOf({ flow: ship, offered: [ship, final] })).toBe(
      null,
    );
  });

  it("reports a step that runs a flow this repo does not have", () => {
    expect(subFlows.problemOf({ flow: ship, offered: [ship] })).toStrictEqual({
      reason: "Step 2 runs /final, a flow this repo does not have.",
      cause: null,
      place: null,
      step: 1,
      files: null,
    });
  });

  it("reports a step that runs the flow it is in", () => {
    const loop = flowOf("loop", { steps: [flowStep("loop")] });

    expect(subFlows.problemOf({ flow: loop, offered: [loop] })?.reason).toBe(
      "Step 1 runs /loop, the flow it is in.",
    );
  });

  it("reports a step that runs a flow which runs another flow", () => {
    const final = flowOf("final", {
      steps: [runStep("tag.sh"), flowStep("notes")],
    });
    const notes = flowOf("notes", { steps: [runStep("notes.sh")] });

    expect(
      subFlows.problemOf({ flow: ship, offered: [ship, final, notes] })?.reason,
    ).toBe(
      "Step 2 runs /final, which runs another flow at its step 2; a sub-flow cannot run one.",
    );
  });

  it("reports a step that runs a flow which has a problem, with its summary", () => {
    const final: Flow = {
      ...flowOf("final", { steps: [] }),
      definition: null,
      problem: {
        reason: "Unknown key `skil`.",
        cause: null,
        place: { line: 3, column: 3, excerpt: [] },
        step: 0,
        files: null,
      },
    };

    expect(
      subFlows.problemOf({ flow: ship, offered: [ship, final] })?.reason,
    ).toBe(
      "Step 2 runs /final, which has a problem: Line 3: unknown key skil.",
    );
  });

  it("keeps the place of the step on the problem", () => {
    const placed = flowOf("ship", {
      steps: [
        { ...flowStep("final"), place: { line: 4, column: 3, excerpt: [] } },
      ],
    });

    expect(
      subFlows.problemOf({ flow: placed, offered: [placed] })?.place,
    ).toStrictEqual({ line: 4, column: 3, excerpt: [] });
  });

  it("runs the personal flow when a personal and a project flow share the name", () => {
    const project = flowOf("final", { steps: [runStep("tag.sh")] });
    const personal = flowOf("final", {
      steps: [runStep("mine.sh")],
      level: "personal",
    });
    const offered = resolution.offered([[ship, project], [personal]]);

    expect(
      subFlows.calleeOf({ step: flowStep("final"), offered })?.ref.level,
    ).toBe("personal");
  });

  it("runs a flow of a plugin by its <namespace>: name", () => {
    const compare = flowOf("acme:compare", { steps: [runStep("compare.sh")] });
    const caller = flowOf("review", { steps: [flowStep("acme:compare")] });

    expect(
      subFlows.calleeOf({ step: flowStep("acme:compare"), offered: [compare] }),
    ).toBe(compare);
    expect(
      subFlows.problemOf({ flow: caller, offered: [caller, compare] }),
    ).toBe(null);
  });

  it("runs the local copy of a flow when the offered list holds it", () => {
    const base = flowOf("final", { steps: [runStep("tag.sh")] });
    const local = flowOf("final", {
      steps: [runStep("tag.sh"), runStep("notes.sh")],
      description: "local copy",
    });
    const offered = resolution.offered([[ship, base], [local]]);

    expect(
      subFlows.calleeOf({ step: flowStep("final"), offered })?.definition
        ?.description,
    ).toBe("local copy");
  });
});
