import { Injectable } from "@nestjs/common";
import type {
  FlowInput,
  ItemValue,
  Step,
} from "@repo/core/modules/flow/domain/flow/flow.types";
import { runsInSession } from "@repo/core/modules/flow/domain/flow/session-step.types";
import { hasConfirm } from "@repo/core/modules/flow/domain/flow/tool-step.types";
import type { Budget } from "@repo/core/modules/flow/domain/flow/variant.types";
import { FlowReferenceDomainService } from "@repo/core/modules/flow/domain/services/flow-reference/flow-reference.domain-service";
import { ItemOverrideDomainService } from "@repo/core/modules/flow/domain/services/item-override/item-override.domain-service";
import { LaunchAskDomainService } from "@repo/core/modules/flow/domain/services/launch-ask/launch-ask.domain-service";
import { StepAgentDomainService } from "@repo/core/modules/flow/domain/services/step-agent/step-agent.domain-service";
import {
  StepIdDomainService,
  stepLabelOf,
} from "@repo/core/modules/flow/domain/services/step-id/step-id.domain-service";
import {
  ToolStepDomainService,
  type WrittenValues,
} from "@repo/core/modules/flow/domain/services/tool-step/tool-step.domain-service";
import { VariantStepDomainService } from "@repo/core/modules/flow/domain/services/variant-step/variant-step.domain-service";
import { StepOrderVO } from "@repo/core/modules/flow/domain/step-order/step-order.vo";
import type { FlowStepResponseDto } from "@repo/core/modules/flow/queries/get-flow/get-flow.response.dto";
import type { FlowInputResponseDto } from "@repo/core/modules/flow/queries/list-flows/list-flows.response.dto";
import type { AgentName } from "@repo/core/modules/session/session.service";

const NOTHING_GIVEN: WrittenValues = { with: null, arguments: null };

function stepOf({
  step,
  index,
  order,
  problem,
  descriptions,
  takesLaunchText,
  written,
  agent,
}: {
  step: Step;
  index: number;
  order: StepOrderVO;
  problem: string | null;
  descriptions: ReadonlyMap<string, string | null>;
  takesLaunchText: boolean;
  written: WrittenValues;
  agent: AgentName | null;
}): FlowStepResponseDto {
  const placed = {
    id: order.idAt(index),
    kind: step.kind,
    next: order.edgesFrom(index, step.kind === "unknown" ? null : step.route),
    problem,
    place: step.place,
    takesLaunchText,
    agent,
    ...written,
    tools: step.kind === "skill" ? step.tools : [],
    confirm: hasConfirm(step) && step.confirm,
  };
  return step.kind === "skill"
    ? {
        ...placed,
        skill: step.skill,
        args: step.args,
        description: descriptions.get(step.skill) ?? null,
        transition: step.transition,
        model: step.model,
        effort: step.effort,
      }
    : {
        ...placed,
        skill: stepLabelOf(step),
        args: argsOf(step),
        description: step.kind === "ask" ? step.question : null,
        transition:
          step.kind === "script" ||
          step.kind === "tool" ||
          step.kind === "flow" ||
          step.kind === "workflow"
            ? "goes-on"
            : "waits",
        model: step.kind === "workflow" ? step.model : null,
        effort: step.kind === "workflow" ? step.effort : null,
      };
}

function agentIn(step: Step): AgentName | null {
  if (step.kind === "merge") return step.resolve.agent;
  return runsInSession(step) ? step.agent : null;
}

function argsOf(step: Step): string | null {
  if (step.kind === "flow") return step.argument;
  return step.kind === "workflow" ? step.args : null;
}

@Injectable()
export class FlowDetailService {
  public constructor(
    private readonly stepIds: StepIdDomainService,
    private readonly variantSteps: VariantStepDomainService,
    private readonly references: FlowReferenceDomainService,
    private readonly overrides: ItemOverrideDomainService,
    private readonly asks: LaunchAskDomainService,
    private readonly toolSteps: ToolStepDomainService,
    private readonly stepAgents: StepAgentDomainService,
  ) {}

  public stepsOf({
    steps,
    descriptions,
    problemOf,
  }: {
    steps: Step[];
    descriptions: ReadonlyMap<string, string | null>;
    problemOf: (step: Step, index: number) => string | null;
  }): FlowStepResponseDto[] {
    const ids = this.stepIds.idsOf(
      steps.map((step) => this.stepIds.sourceOf(step)),
    );
    const order = new StepOrderVO({ ids });
    return steps.map((step, index) =>
      stepOf({
        step,
        index,
        order,
        descriptions,
        problem: problemOf(step, index),
        takesLaunchText: this.asks.takesText(step),
        written:
          step.kind === "tool"
            ? this.toolSteps.writtenOf(step.given)
            : NOTHING_GIVEN,
        agent: this.stepAgents.otherThanTask(agentIn(step)),
      }),
    );
  }

  private listInputOf(step: Step): string | null {
    const foreach = hasConfirm(step) ? step.foreach : null;
    const read = this.references
      .referencesOf(foreach ?? "")
      .flatMap(({ ref }) => (ref?.kind === "input" ? [ref.name] : []));
    return read.at(0) ?? null;
  }

  public inputsOf(
    inputs: FlowInput[],
    steps: readonly Step[],
  ): FlowInputResponseDto[] {
    const budgetOf = this.budgetsOf(steps);
    return inputs.map(({ suggest, ...input }) => ({
      ...input,
      suggests: suggest !== null,
      items:
        input.types.includes("list") && input.default !== null
          ? this.references.itemsOf(input.default).map((value) => ({
              value,
              label: this.references.labelOf(value),
              budget: budgetOf(input.name, value),
            }))
          : null,
      budget: budgetOf(input.name, null),
    }));
  }

  private budgetsOf(
    steps: readonly Step[],
  ): (input: string, item: ItemValue | null) => Budget | null {
    const ids = this.stepIds.idsOf(
      steps.map((step) => this.stepIds.sourceOf(step)),
    );
    const variantStepAt = this.variantSteps.variantStepsOf(
      { keep: null },
      { steps, ids },
    );
    const at = steps.findIndex(
      (step, index) =>
        variantStepAt[index] !== null && this.listInputOf(step) !== null,
    );
    return (input, item) => {
      const step = steps[at];
      return step === undefined || this.listInputOf(step) !== input
        ? null
        : this.overrides.declaredBudgetOf(
            {
              kind: step.kind,
              agent: step.kind === "skill" ? step.agent : null,
              variantStep: variantStepAt[at] ?? null,
            },
            item,
          );
    };
  }
}
