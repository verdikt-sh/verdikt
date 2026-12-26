import { Injectable } from "@nestjs/common";
import type { FlowRunAggregate } from "@repo/core/modules/flow/domain/flow-run/flow-run.aggregate";
import { ItemOverrideDomainService } from "@repo/core/modules/flow/domain/services/item-override/item-override.domain-service";
import { SkillService } from "@repo/core/modules/skill/skill.service";
import { WorktreeService } from "@repo/core/modules/worktree/worktree.service";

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
    return place !== null && (await this.skills.hasLeft(skill, place))
      ? `This step calls /${skill}, a skill this device no longer has. Start the flow again with a skill of the repo or your own.`
      : null;
  }
}
