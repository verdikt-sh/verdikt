import type {
  RollbackClue,
  RollbackEvidence,
} from "@repo/core/modules/sync/domain/services/server-rollback/rollback-clue.types";

export class CursorClue implements RollbackClue {
  public readonly name = "cursor";

  public betrays({ known, answer }: RollbackEvidence): boolean {
    return answer.reached !== null && answer.reached < known.cursor;
  }
}
