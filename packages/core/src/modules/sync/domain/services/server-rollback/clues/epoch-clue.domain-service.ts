import type {
  RollbackClue,
  RollbackEvidence,
} from "@repo/core/modules/sync/domain/services/server-rollback/rollback-clue.types";

export class EpochClue implements RollbackClue {
  public readonly name = "epoch";

  public betrays({ answer }: RollbackEvidence): boolean {
    return answer.follows === false;
  }
}
