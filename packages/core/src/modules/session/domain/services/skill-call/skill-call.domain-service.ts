import { Injectable } from "@nestjs/common";
import type { AgentEvent } from "@repo/core/modules/agent-provider/domain/agent/agent.types";
import type {
  SkillCall,
  SkillCallFacts,
} from "@repo/core/modules/session/domain/session/session.types";
import { skillOfCall } from "@repo/core/modules/skill/domain/skill/frozen-skill.catalog";

const SKILL_EXPANSION = "slash_command";

const BUILT_IN_COMMAND = "builtin";

export interface StepPrompt {
  pending: boolean;
  promptId: string | null;
}

export interface SkillCallReport {
  event: AgentEvent;
  promptId: string | null;
  skillCall: SkillCallFacts | null;
  step: StepPrompt;
}

@Injectable()
export class SkillCallDomainService {
  public callOf({
    event,
    promptId,
    skillCall,
    step,
  }: SkillCallReport): SkillCall | null {
    if (skillCall === null) {
      return null;
    }
    if (event === "tool-started") {
      return skillCall.toolSkill === null || skillCall.toolSkill === ""
        ? null
        : { skill: skillOfCall(skillCall.toolSkill), caller: "agent" };
    }
    if (
      event !== "prompt-expanded" ||
      skillCall.expansionType !== SKILL_EXPANSION ||
      skillCall.commandSource === BUILT_IN_COMMAND ||
      skillCall.commandName === null ||
      skillCall.commandName === ""
    ) {
      return null;
    }
    return {
      skill: skillOfCall(skillCall.commandName),
      caller: this.isStepPrompt(promptId, step) ? "flow" : "person",
    };
  }

  public stepPromptAfter({
    event,
    promptId,
    step,
  }: Omit<SkillCallReport, "skillCall">): StepPrompt {
    if (
      !step.pending ||
      (event !== "prompt-submitted" && event !== "prompt-expanded")
    ) {
      return step;
    }
    return { pending: false, promptId };
  }

  private isStepPrompt(promptId: string | null, step: StepPrompt): boolean {
    return step.pending || (promptId !== null && promptId === step.promptId);
  }
}
