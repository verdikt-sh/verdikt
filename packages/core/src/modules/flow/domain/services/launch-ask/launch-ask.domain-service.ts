import { Injectable } from "@nestjs/common";
import { LAUNCH_TEXT_PLACEHOLDER } from "@repo/core/modules/flow/domain/flow/flow.catalog";
import type {
  FlowDefinition,
  Step,
} from "@repo/core/modules/flow/domain/flow/flow.types";
import type { LaunchAsk } from "@repo/core/modules/flow/domain/flow/launch-ask.types";
import { StepSuspensionDomainService } from "@repo/core/modules/flow/domain/services/step-suspension/step-suspension.domain-service";

@Injectable()
export class LaunchAskDomainService {
  public constructor(
    private readonly suspensions: StepSuspensionDomainService,
  ) {}

  public askOf({
    inputs,
    steps,
  }: Pick<FlowDefinition, "inputs" | "steps">): LaunchAsk {
    if (inputs.length > 0) {
      return "inputs";
    }
    return steps.some((step) => this.takesText(step)) ? "text" : "nothing";
  }

  public firstAskIn({ steps }: Pick<FlowDefinition, "steps">): number | null {
    const index = steps.findIndex((step) => this.asks(step));
    return index === -1 ? null : index + 1;
  }

  private asks(step: Step): boolean {
    return (
      this.suspensions.suspends(step) ||
      (step.kind === "tool" && step.confirm) ||
      (step.kind === "skill" && step.transition === "waits")
    );
  }

  public takesText(step: Step): boolean {
    switch (step.kind) {
      case "skill":
        return step.args?.includes(LAUNCH_TEXT_PLACEHOLDER) ?? true;
      case "workflow":
        return step.args?.includes(LAUNCH_TEXT_PLACEHOLDER) ?? false;
      case "flow":
        return step.argument === null;
      case "script":
      case "tool":
      case "ask":
      case "choose":
      case "merge":
      case "unknown":
      default:
        return false;
    }
  }
}
