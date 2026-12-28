import { Injectable } from "@nestjs/common";
import { PERSONAL_SPACE_ID } from "@repo/core/modules/agent-account/domain/agent-account.catalog";
import type { SessionChoice } from "@repo/core/modules/agent-account/domain/agent-account.types";

export interface AccountsKnown {
  ownId: string;
  accountIds: readonly string[];
  spaces: ReadonlyMap<string, string | null>;
}

@Injectable()
export class AccountResolutionDomainService {
  public ofSpace(
    spaceId: string,
    { ownId, accountIds, spaces }: AccountsKnown,
  ): string | null {
    if (accountIds.length === 1) {
      return ownId;
    }
    const chosen = spaces.get(spaceId);
    if (chosen === undefined) {
      return spaceId === PERSONAL_SPACE_ID ? ownId : null;
    }
    return chosen !== null && accountIds.includes(chosen) ? chosen : null;
  }

  public ofSession(
    { spaceId, choice }: { spaceId: string; choice: SessionChoice | null },
    known: AccountsKnown,
  ): string | null {
    return choice !== null && this.isStanding(choice, { spaceId, known })
      ? choice.accountId
      : this.ofSpace(spaceId, known);
  }

  public isStanding(
    choice: SessionChoice,
    { spaceId, known }: { spaceId: string; known: AccountsKnown },
  ): boolean {
    return (
      choice.spaceId === spaceId && known.accountIds.includes(choice.accountId)
    );
  }
}
