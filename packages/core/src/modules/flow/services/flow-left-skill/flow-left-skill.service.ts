import { Injectable } from "@nestjs/common";
import type { FlowRunAggregate } from "@repo/core/modules/flow/domain/flow-run/flow-run.aggregate";
import { ItemOverrideDomainService } from "@repo/core/modules/flow/domain/services/item-override/item-override.domain-service";
import {
  type SkillLeaving,
  SkillService,
} from "@repo/core/modules/skill/skill.service";
import { WorktreeService } from "@repo/core/modules/worktree/worktree.service";

const LEFT_SKILL: Record<SkillLeaving, (skill: string) => string> = {
  plugin: (skill) =>
    `This step calls /${skill}, a skill of the organisation plugin this device does not have now. Connect to the organisation, then retry the step.`,
  skill: (skill) =>
    `This step calls /${skill}, which the organisation plugin no longer has. Put the skill back in the plugin, then retry the step.`,
};

@Injectable()
export class FlowLeftSkillService {
  public constructor(
    private readonly overrides: ItemOverrideDomainService,
    private readonly worktrees: WorktreeService,
    private readonly skills: SkillService,
  ) {}

  public async leftAt(
    run: FlowRunAggregate,
    seq: number,
  ): Promise<string | null> {
    const step = run.path().snapshotStep(seq);
    if (step?.kind !== "skill") {
      return null;
    }
    const item = run.stepAt(seq)?.item?.value ?? null;
    const { skill } = this.overrides.applied(step, item);
    if (run.snapshot.skillVersions.some((one) => one.skill === skill)) {
      return null;
    }
    const place = await this.worktrees.repoPlaceOf(run.taskId);
    const leaving =
      place === null ? null : await this.skills.leavingOf(skill, place);
    return leaving === null ? null : LEFT_SKILL[leaving](skill);
  }
}
