import { Inject, Injectable } from "@nestjs/common";

import {
  SKILL_USES_DB,
  type SkillUsesDb,
} from "~/skill-uses/database/skill-uses.tables";

export interface ReceivedFlowStepStart {
  id: string;
  at: Date;
  flow: string;
  flowLevel: string;
  run: string;
  task: string;
  step: number;
  steps: number;
  repo: string | null;
}

export interface KeptStepStarts {
  organizationId: string;
  memberId: string;
  starts: readonly ReceivedFlowStepStart[];
  at: Date;
}

@Injectable()
export class FlowStepStartRepository {
  public constructor(@Inject(SKILL_USES_DB) private readonly db: SkillUsesDb) {}

  public async insertMany({
    organizationId,
    memberId,
    starts,
    at,
  }: KeptStepStarts): Promise<number> {
    if (starts.length === 0) {
      return 0;
    }
    const result = await this.db
      .insertInto("flow_step_start")
      .values(
        starts.map((start) => ({
          org_id: organizationId,
          id: start.id,
          member_id: memberId,
          at: start.at,
          flow: start.flow,
          flow_level: start.flowLevel,
          flow_run: start.run,
          task_id: start.task,
          flow_step: start.step,
          flow_steps: start.steps,
          repo: start.repo,
          created_at: at,
        })),
      )
      .onConflict((conflict) => conflict.columns(["org_id", "id"]).doNothing())
      .executeTakeFirst();
    return Number(result.numInsertedOrUpdatedRows ?? 0n);
  }
}
