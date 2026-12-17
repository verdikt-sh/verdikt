import { Injectable } from "@nestjs/common";
import type {
  SharedSkillUse,
  SharedFlowStepStart,
  SharedSkillUseLevel,
  SharingScope,
  SkillUse,
  SkillUseLevel,
  FlowStepStart,
} from "@repo/core/modules/skill-use/domain/skill-use/skill-use.types";

function isShared(level: SkillUseLevel): level is SharedSkillUseLevel {
  return level !== "personal";
}

@Injectable()
export class SkillUseSharingDomainService {
  public shared(
    { at, level, flowLevel, ...use }: SkillUse,
    { orgId, taskOrgId }: SharingScope,
  ): SharedSkillUse | null {
    if ((taskOrgId ?? use.org) !== orgId || !isShared(level)) {
      return null;
    }
    const inFlow = flowLevel === null || isShared(flowLevel);
    return {
      id: use.id,
      at: at.toISOString(),
      skill: use.skill,
      level,
      caller: use.caller,
      flow: inFlow ? use.flow : null,
      flowLevel: inFlow ? flowLevel : null,
      flowRun: inFlow ? use.flowRun : null,
      flowStep: inFlow ? use.flowStep : null,
      flowSteps: inFlow ? use.flowSteps : null,
      repo: use.repo,
      task: use.task,
      session: use.session,
      conversation: use.conversation,
      model: use.model,
      effort: use.effort,
    };
  }

  public sharedFlowStepStart(
    { at, flowLevel, ...start }: FlowStepStart,
    { orgId, taskOrgId }: SharingScope,
  ): SharedFlowStepStart | null {
    if ((taskOrgId ?? start.org) !== orgId || !isShared(flowLevel)) {
      return null;
    }
    return {
      id: start.id,
      at: at.toISOString(),
      flow: start.flow,
      flowLevel,
      run: start.run,
      task: start.task,
      step: start.step,
      steps: start.steps,
      repo: start.repo,
    };
  }
}
