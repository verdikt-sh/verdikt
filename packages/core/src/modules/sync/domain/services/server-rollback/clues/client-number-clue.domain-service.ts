import type {
  RollbackClue,
  RollbackEvidence,
} from "@repo/core/modules/sync/domain/services/server-rollback/rollback-clue.types";

export class ClientNumberClue implements RollbackClue {
  public readonly name = "client-number";

  public betrays({ known, answer }: RollbackEvidence): boolean {
    return (
      answer.lastMutationId !== null &&
      answer.lastMutationId < known.lastMutationId
    );
  }
}
