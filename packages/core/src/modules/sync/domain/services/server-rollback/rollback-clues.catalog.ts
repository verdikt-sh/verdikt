import { ClientNumberClue } from "@repo/core/modules/sync/domain/services/server-rollback/clues/client-number-clue.domain-service";
import { CursorClue } from "@repo/core/modules/sync/domain/services/server-rollback/clues/cursor-clue.domain-service";
import { EpochClue } from "@repo/core/modules/sync/domain/services/server-rollback/clues/epoch-clue.domain-service";
import type { RollbackClue } from "@repo/core/modules/sync/domain/services/server-rollback/rollback-clue.types";

export const ROLLBACK_CLUES: readonly RollbackClue[] = [
  new EpochClue(),
  new ClientNumberClue(),
  new CursorClue(),
];
