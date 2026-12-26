import { Injectable } from "@nestjs/common";
import { FLOW_TOKEN } from "@repo/core/modules/flow/domain/flow/flow.catalog";
import type { Flow } from "@repo/core/modules/flow/domain/flow/flow.types";
import { FlowInputDomainService } from "@repo/core/modules/flow/domain/services/flow-input/flow-input.domain-service";
import type { SkillPick } from "@repo/core/modules/flow/domain/skill-pick/skill-pick.types";
import { SkillReferenceVO } from "@repo/core/modules/flow/domain/skill-reference/skill-reference.vo";

export interface FlowSkillPickInput {
  prompt: string;
  filled: Readonly<Record<string, string>> | null;
}

export interface PickedFlow {
  flow: Flow;
  picks: SkillPick[];
}

@Injectable()
export class FlowSkillPickDomainService {
  public constructor(private readonly inputs: FlowInputDomainService) {}

  public pickedIn(
    flow: Flow,
    { prompt, filled }: FlowSkillPickInput,
  ): PickedFlow {
    const { definition } = flow;
    if (definition === null) {
      return { flow, picks: [] };
    }
    const argument = FLOW_TOKEN.exec(prompt.trim())?.groups?.argument ?? "";
    const offered = this.inputs.skillPicksOf(definition.inputs, {
      argument: argument.trim(),
      filled,
    });
    const picks = new Set<SkillPick>();
    const steps = definition.steps.map((step) => {
      const input =
        step.kind === "skill"
          ? new SkillReferenceVO({ skill: step.skill }).input()
          : null;
      const pick = offered.find((one) => one.input === input);
      if (step.kind !== "skill" || pick === undefined) {
        return step;
      }
      picks.add(pick);
      return { ...step, skill: pick.skill };
    });
    return {
      flow: { ...flow, definition: { ...definition, steps } },
      picks: [...picks],
    };
  }
}
