import type { SharedSkillUse } from "@repo/core/modules/server/adapters/server-api/server-api.port";
import {
  isPersonalFlowStepStart,
  type SharedFlowStepStart,
  sharedFlowStepStartSchema,
} from "@repo/server-contract/shared-flow-step-start";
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

export interface FlowStepStartsByFit {
  fit: SharedFlowStepStart[];
  unfit: string[];
}

export function flowStepStartsByFit(
  starts: readonly SharedFlowStepStart[],
): FlowStepStartsByFit {
  const sorted: FlowStepStartsByFit = { fit: [], unfit: [] };
  for (const start of starts) {
    const read = sharedFlowStepStartSchema.safeParse(start);
    if (
      read.success &&
      read.data.step < read.data.steps &&
      !isPersonalFlowStepStart(read.data)
    ) {
      sorted.fit.push(read.data);
    } else {
      sorted.unfit.push(start.id);
    }
  }
  return sorted;
}
