import { Injectable } from "@nestjs/common";
import { claudeCodeVersionOf } from "@repo/core/modules/friction/domain/friction/friction-agent.catalog";
import type { Friction } from "@repo/core/modules/friction/domain/friction/friction.types";
import type { FrictionUpload } from "@repo/core/modules/server/adapters/server-api/server-api.port";
import { reportedFrictionSchema } from "@repo/server-contract/frictions.contract";

@Injectable()
export class FrictionReportMapper {
  public toUpload(friction: Friction): FrictionUpload | null {
    const agentVersion = this.presentOrNull(friction.agentVersion);
    const upload: FrictionUpload = {
      id: friction.id,
      reportedAt: friction.reportedAt.toISOString(),
      sentence: friction.sentence,
      taskId: friction.taskId,
      sessionId: friction.sessionId,
      repo: {
        name: friction.repo.name,
        remote: this.presentOrNull(friction.repo.remote),
      },
      model: friction.model,
      claudeCodeVersion: claudeCodeVersionOf(friction.agent, agentVersion),
      agent: friction.agent,
      agentVersion,
    };
    return reportedFrictionSchema.safeParse(upload).success ? upload : null;
  }

  private presentOrNull(value: string | null): string | null {
    return value === "" ? null : value;
  }
}
