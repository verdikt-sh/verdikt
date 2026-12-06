import { Injectable } from "@nestjs/common";
import type {
  SharedSkillUse,
  SharedSkillUseLevel,
  SharingScope,
  SkillUse,
  SkillUseLevel,
} from "@repo/core/modules/skill-use/domain/skill-use/skill-use.types";
import { sharedSkillUseSchema } from "@repo/server-contract/shared-skill-use";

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
      repo: use.repo,
      task: use.task,
      session: use.session,
      conversation: use.conversation,
      model: use.model,
      effort: use.effort,
    };
  }

  public fits(use: SharedSkillUse): boolean {
    return sharedSkillUseSchema.safeParse(use).success;
  }
}
