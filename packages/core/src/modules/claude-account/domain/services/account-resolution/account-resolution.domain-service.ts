import { Injectable } from "@nestjs/common";
import { ArgumentInvalidException } from "@repo/core/libs/exceptions/exception";
import { ACCOUNT_LEVELS } from "@repo/core/modules/claude-account/domain/claude-account.catalog";
import type {
  LevelAnswer,
  ResolvedAccount,
} from "@repo/core/modules/claude-account/domain/claude-account.types";

@Injectable()
export class AccountResolutionDomainService {
  public resolved(answers: readonly LevelAnswer[]): ResolvedAccount {
    for (const level of ACCOUNT_LEVELS) {
      const choice =
        answers.find((found) => found.level === level && found.choice !== null)
          ?.choice ?? null;
      if (choice !== null) {
        return { choice, level };
      }
    }
    throw new ArgumentInvalidException(
      "no level chose a Claude account, though the default source always chooses one",
    );
  }
}
