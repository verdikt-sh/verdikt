import { Inject, Injectable, type OnModuleInit } from "@nestjs/common";
import {
  FLOW_RUN_REPOSITORY,
  type FlowRunRepositoryPort,
} from "@repo/core/modules/flow/database/flow-run/flow-run.repository.port";
import { ItemOverrideDomainService } from "@repo/core/modules/flow/domain/services/item-override/item-override.domain-service";
import { RunSkillsService } from "@repo/core/modules/flow/services/run-skills/run-skills.service";
import { SessionService } from "@repo/core/modules/session/session.service";
import { SkillService } from "@repo/core/modules/skill/skill.service";
import { WorktreeService } from "@repo/core/modules/worktree/worktree.service";

@Injectable()
export class FlowStepSkillService implements OnModuleInit {
  public constructor(
    @Inject(FLOW_RUN_REPOSITORY) private readonly runs: FlowRunRepositoryPort,
    private readonly sessions: SessionService,
    private readonly skills: SkillService,
    private readonly worktrees: WorktreeService,
    private readonly overrides: ItemOverrideDomainService,
    private readonly runSkills: RunSkillsService,
  ) {}

  public onModuleInit(): void {
    this.sessions.skillFilesWith({
      fileOf: (sessionId) => this.fileOf(sessionId),
    });
  }

  private async fileOf(sessionId: string): Promise<string | null> {
    const run = await this.runs.bySessionId(sessionId);
    const step = run?.runs().stepOf(sessionId) ?? null;
    const snapshot =
      run === null || step === null ? null : run.path().snapshotStep(step.seq);
    if (run === null || step === null || snapshot?.kind !== "skill") {
      return null;
    }
    const { skill } = this.overrides.applied(
      snapshot,
      step.item?.value ?? null,
    );
    const frozen = await this.runSkills.fileOf(run, skill);
    if (frozen !== null) {
      return frozen;
    }
    const place = run.isLaneAt(step.seq)
      ? await this.worktrees.laneAt({
          taskId: run.taskId,
          runId: run.id,
          seq: step.seq,
        })
      : await this.worktrees.placeOf(run.taskId);
    return this.skills.fileOf(skill, place?.path ?? null);
  }
}
