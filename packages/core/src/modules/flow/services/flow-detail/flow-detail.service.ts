import { Injectable } from "@nestjs/common";
import type {
  FlowInput,
  Step,
} from "@repo/core/modules/flow/domain/flow/flow.types";
import { stepLabelOf } from "@repo/core/modules/flow/domain/services/flow-resolution/flow-resolution.domain-service";
import { StepIdDomainService } from "@repo/core/modules/flow/domain/services/step-id/step-id.domain-service";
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
}: {
  step: Step;
  index: number;
  order: StepOrderVO;
  problem: string | null;
  descriptions: ReadonlyMap<string, string | null>;
}): FlowStepResponseDto {
  const placed = {
    id: order.idAt(index),
    kind: step.kind,
    next: order.edgesFrom(index, step.kind === "unknown" ? null : step.route),
    problem,
    place: step.kind === "unknown" ? null : step.place,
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
        args: null,
        description: step.kind === "ask" ? step.question : null,
        transition: step.kind === "script" ? "goes-on" : "waits",
        model: null,
        effort: null,
      };
}

@Injectable()
export class FlowDetailService {
  public constructor(private readonly stepIds: StepIdDomainService) {}

  public stepsOf({
    steps,
    descriptions,
    problemOf,
  }: {
    steps: Step[];
    descriptions: ReadonlyMap<string, string | null>;
    problemOf: (step: Step, index: number) => string | null;
  }): FlowStepResponseDto[] {
    const order = new StepOrderVO({
      ids: this.stepIds.idsOf(steps.map((step) => this.stepIds.sourceOf(step))),
    });
    return steps.map((step, index) =>
      stepOf({
        step,
        index,
        order,
        descriptions,
        problem: problemOf(step, index),
      }),
    );
  }

  public inputsOf(inputs: FlowInput[]): FlowInputResponseDto[] {
    return inputs.map(({ suggest, ...input }) => ({
      ...input,
      suggests: suggest !== null,
    }));
  }
}
