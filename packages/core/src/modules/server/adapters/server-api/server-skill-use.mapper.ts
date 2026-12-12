import type { SharedSkillUse } from "@repo/core/modules/server/adapters/server-api/server-api.port";
import {
  type SharedSkillUse as ContractSkillUse,
  isPersonalSkillUse,
  sharedSkillUseSchema,
} from "@repo/server-contract/shared-skill-use";

export interface SkillUsesByFit {
  fit: ContractSkillUse[];
  unfit: string[];
}

function contractUseOf(use: SharedSkillUse): ContractSkillUse {
  return {
    id: use.id,
    at: use.at,
    skill: use.skill,
    level: use.level,
    caller: use.caller,
    flow: use.flow,
    flowLevel: use.flowLevel,
    flowRun: use.flowRun,
    flowStep: use.flowStep,
    flowSteps: use.flowSteps,
    repo: use.repo,
    task: use.task,
    session: use.session,
    conversation: use.conversation,
    model: use.model,
    effort: use.effort,
  };
}

export function skillUsesByFit(
  uses: readonly SharedSkillUse[],
): SkillUsesByFit {
  const sorted: SkillUsesByFit = { fit: [], unfit: [] };
  for (const use of uses) {
    const one = contractUseOf(use);
    if (
      sharedSkillUseSchema.safeParse(one).success &&
      !isPersonalSkillUse(one)
    ) {
      sorted.fit.push(one);
    } else {
      sorted.unfit.push(use.id);
    }
  }
  return sorted;
}
