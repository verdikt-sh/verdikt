import { Injectable } from "@nestjs/common";
import { LAUNCH_TEXT_PLACEHOLDER } from "@repo/core/modules/flow/domain/flow/flow.catalog";
import type {
  FlowInput,
  ItemValue,
  Step,
} from "@repo/core/modules/flow/domain/flow/flow.types";
import type { Budget } from "@repo/core/modules/flow/domain/flow/variant.types";
import { FlowReferenceDomainService } from "@repo/core/modules/flow/domain/services/flow-reference/flow-reference.domain-service";
import { stepLabelOf } from "@repo/core/modules/flow/domain/services/flow-resolution/flow-resolution.domain-service";
import { ItemOverrideDomainService } from "@repo/core/modules/flow/domain/services/item-override/item-override.domain-service";
import { StepIdDomainService } from "@repo/core/modules/flow/domain/services/step-id/step-id.domain-service";
import { VariantStepDomainService } from "@repo/core/modules/flow/domain/services/variant-step/variant-step.domain-service";
import { StepOrderVO } from "@repo/core/modules/flow/domain/step-order/step-order.vo";
import type {
  FlowInputResponseDto,
  FlowStepResponseDto,
} from "@repo/core/modules/flow/queries/get-flow/get-flow.response.dto";

function stepOf({
  step,
  index,
  order,
  problem,
  descriptions,
  variants,
}: {
  step: Step;
  index: number;
  order: StepOrderVO;
  problem: string | null;
  descriptions: ReadonlyMap<string, string | null>;
  variants: Pick<FlowStepResponseDto, "variantStep" | "listInput">;
}): FlowStepResponseDto {
  const placed = {
    id: order.idAt(index),
    kind: step.kind,
    next: order.edgesFrom(index, step.kind === "unknown" ? null : step.route),
    problem,
    place: step.kind === "unknown" ? null : step.place,
    takesLaunchText: takesLaunchText(step),
    ...variants,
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
          step.kind === "flow" ||
          step.kind === "workflow"
            ? "goes-on"
            : "waits",
        model: null,
        effort: null,
      };
}

function argsOf(step: Step): string | null {
  if (step.kind === "flow") return step.argument;
  return step.kind === "workflow" ? step.args : null;
}

function takesLaunchText(step: Step): boolean {
  switch (step.kind) {
    case "skill":
      return step.args?.includes(LAUNCH_TEXT_PLACEHOLDER) ?? true;
    case "workflow":
      return step.args?.includes(LAUNCH_TEXT_PLACEHOLDER) ?? false;
    case "flow":
      return step.argument === null;
    case "script":
    case "ask":
    case "choose":
    case "merge":
    case "unknown":
    default:
      return false;
  }
}

@Injectable()
export class FlowDetailService {
  public constructor(
    private readonly stepIds: StepIdDomainService,
    private readonly variantSteps: VariantStepDomainService,
    private readonly references: FlowReferenceDomainService,
    private readonly overrides: ItemOverrideDomainService,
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
    const variantStepAt = this.variantSteps.variantStepsOf(
      { keep: null },
      { steps, ids },
    );
    return steps.map((step, index) =>
      stepOf({
        step,
        index,
        order,
        descriptions,
        problem: problemOf(step, index),
        variants: {
          variantStep: variantStepAt[index] !== null,
          listInput: this.listInputOf(step),
        },
      }),
    );
  }

  private listInputOf(step: Step): string | null {
    const foreach =
      step.kind === "skill" || step.kind === "script" ? step.foreach : null;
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
