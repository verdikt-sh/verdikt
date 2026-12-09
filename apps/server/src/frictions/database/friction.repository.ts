import { Inject, Injectable } from "@nestjs/common";

import type {
  FrictionRepositoryPort,
  MemberFriction,
} from "~/frictions/database/friction.repository.port";
import {
  FRICTIONS_DB,
  type FrictionsDb,
} from "~/frictions/database/frictions.tables";

@Injectable()
export class FrictionRepository implements FrictionRepositoryPort {
  public constructor(@Inject(FRICTIONS_DB) private readonly db: FrictionsDb) {}

  public async insertMany(
    frictions: readonly MemberFriction[],
  ): Promise<number> {
    if (frictions.length === 0) {
      return 0;
    }
    const stored = await this.db
      .insertInto("friction")
      .values(
        frictions.map((friction) => ({
          member_id: friction.memberId,
          id: friction.id,
          org_id: friction.orgId,
          task_id: friction.taskId,
          session_id: friction.sessionId,
          repo_name: friction.repoName,
          repo_remote: friction.repoRemote,
          sentence: friction.sentence,
          model: friction.model,
          claude_code_version: friction.claudeCodeVersion,
          reported_at: friction.reportedAt,
          received_at: friction.receivedAt,
        })),
      )
      .onConflict((conflict) =>
        conflict.columns(["member_id", "id"]).doNothing(),
      )
      .returning("id")
      .execute();
    return stored.length;
  }
}
