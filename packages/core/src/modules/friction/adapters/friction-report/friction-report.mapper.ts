import { Injectable } from "@nestjs/common";
import { AGENT_BEFORE_NAMES } from "@repo/core/modules/friction/domain/friction/friction-agent.catalog";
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
      claudeCodeVersion:
        friction.agent === AGENT_BEFORE_NAMES ? agentVersion : null,
      agent: friction.agent,
      agentVersion,
    };
    return reportedFrictionSchema.safeParse(upload).success ? upload : null;
  }

  private presentOrNull(value: string | null): string | null {
    return value === "" ? null : value;
  }
}
