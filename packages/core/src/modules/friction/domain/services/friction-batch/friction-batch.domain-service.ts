import { Injectable } from "@nestjs/common";
import type { FrictionMember } from "@repo/core/modules/friction/domain/friction-upload/friction-upload.types";
import type { Friction } from "@repo/core/modules/friction/domain/friction/friction.types";

export const FRICTIONS_PER_BATCH = 100;

@Injectable()
export class FrictionBatchDomainService {
  public readonly size = FRICTIONS_PER_BATCH;

  public batchOf(
    frictions: readonly Friction[],
    { orgId, owner }: FrictionMember,
  ): Friction[] {
    return frictions
      .filter(
        (friction) => friction.orgId === orgId && friction.owner === owner,
      )
      .slice(0, this.size);
  }
}
