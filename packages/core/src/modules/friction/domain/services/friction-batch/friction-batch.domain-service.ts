import { Injectable } from "@nestjs/common";
import type { FrictionMember } from "@repo/core/modules/friction/domain/friction-upload/friction-upload.types";
import type { Friction } from "@repo/core/modules/friction/domain/friction/friction.types";

export const FRICTIONS_PER_BATCH = 100;

export interface FrictionBatchInput {
  frictions: readonly Friction[];
  member: FrictionMember;
  taskOrgIds: ReadonlyMap<string, string | null>;
}

@Injectable()
export class FrictionBatchDomainService {
  public readonly size = FRICTIONS_PER_BATCH;

  public batchOf({
    frictions,
    member: { orgId, owner },
    taskOrgIds,
  }: FrictionBatchInput): Friction[] {
    return frictions
      .filter(
        (friction) =>
          friction.orgId === orgId &&
          friction.owner === owner &&
          (taskOrgIds.get(friction.taskId) ?? orgId) === orgId,
      )
      .slice(0, this.size);
  }
}
