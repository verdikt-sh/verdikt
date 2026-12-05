import { Injectable } from "@nestjs/common";
import type { FrictionLogPage } from "@repo/core/modules/friction/adapters/friction-log/friction-log.port";
import type { FrictionMember } from "@repo/core/modules/friction/domain/friction-upload/friction-upload.types";
import type { Friction } from "@repo/core/modules/friction/domain/friction/friction.types";
import type { FrictionUpload } from "@repo/core/modules/server/adapters/server-api/server-api.port";
import {
  FRICTIONS_PER_REPORT,
  reportedFrictionSchema,
} from "@repo/server-contract/frictions.contract";

export interface FrictionBatch {
  uploads: FrictionUpload[];
  unsendable: string[];
}

function uploadOf({
  id,
  reportedAt,
  sentence,
  taskId,
  sessionId,
  repo,
  model,
  claudeCodeVersion,
}: Friction): FrictionUpload {
  return {
    id,
    reportedAt: reportedAt.toISOString(),
    sentence,
    taskId,
    sessionId,
    repo: { name: repo.name, remote: repo.remote === "" ? null : repo.remote },
    model,
    claudeCodeVersion: claudeCodeVersion === "" ? null : claudeCodeVersion,
  };
}

@Injectable()
export class FrictionBatchDomainService {
  public readonly size = FRICTIONS_PER_REPORT;

  public batchOf(
    { entries }: FrictionLogPage,
    { orgId, owner }: FrictionMember,
  ): FrictionBatch {
    const batch: FrictionBatch = { uploads: [], unsendable: [] };
    const frictions = entries
      .flatMap(({ friction }) => (friction === null ? [] : [friction]))
      .filter(
        (friction) => friction.orgId === orgId && friction.owner === owner,
      )
      .slice(0, this.size);
    for (const friction of frictions) {
      const upload = uploadOf(friction);
      if (reportedFrictionSchema.safeParse(upload).success) {
        batch.uploads.push(upload);
      } else {
        batch.unsendable.push(friction.id);
      }
    }
    return batch;
  }
}
