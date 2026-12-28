import { Injectable } from "@nestjs/common";
import type { RollbackEvidence } from "@repo/core/modules/sync/domain/services/server-rollback/rollback-clue.types";
import { ROLLBACK_CLUES } from "@repo/core/modules/sync/domain/services/server-rollback/rollback-clues.catalog";

@Injectable()
export class ServerRollbackDomainService {
  public clueIn(evidence: RollbackEvidence): string | null {
    return ROLLBACK_CLUES.find((clue) => clue.betrays(evidence))?.name ?? null;
  }
}
