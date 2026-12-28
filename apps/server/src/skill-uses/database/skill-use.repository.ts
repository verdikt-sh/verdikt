import { Inject, Injectable } from "@nestjs/common";

import type {
  KeptSkillUses,
  SkillUseRepositoryPort,
} from "~/skill-uses/database/skill-use.repository.port";
import {
  SKILL_USES_DB,
  type SkillUsesDb,
} from "~/skill-uses/database/skill-uses.tables";

@Injectable()
export class SkillUseRepository implements SkillUseRepositoryPort {
  public constructor(@Inject(SKILL_USES_DB) private readonly db: SkillUsesDb) {}

  public async insertMany({
    organizationId,
    memberId,
    uses,
    at,
  }: KeptSkillUses): Promise<number> {
    if (uses.length === 0) {
      return 0;
    }
    const result = await this.db
      .insertInto("skill_use")
      .values(
        uses.map((use) => ({
          org_id: organizationId,
          id: use.id,
          member_id: memberId,
          at: use.at,
          skill: use.skill,
          level: use.level,
          caller: use.caller,
          flow: use.flow,
          flow_level: use.flowLevel,
          flow_run: use.flowRun,
          flow_step: use.flowStep,
          flow_steps: use.flowSteps,
          repo: use.repo,
          task_id: use.task,
          session_id: use.session,
          conversation_id: use.conversation,
          model: use.model,
          effort: use.effort,
          created_at: at,
        })),
      )
      .onConflict((conflict) => conflict.columns(["org_id", "id"]).doNothing())
      .executeTakeFirst();
    return Number(result.numInsertedOrUpdatedRows ?? 0n);
  }
}
