import { Injectable } from "@nestjs/common";
import type { ConversationHold } from "@repo/core/modules/cost/domain/conversation-hold/conversation-hold.types";
import type { CostSpace } from "@repo/core/modules/cost/domain/cost-place/cost-place.types";
import type { ReplyTokens } from "@repo/core/modules/cost/domain/token-reading/token-reading.types";

export const COUNTED_BACK_MS = 30 * 24 * 60 * 60 * 1000;

@Injectable()
export class CostCountingDomainService {
  public sessionOf(
    holds: readonly ConversationHold[],
    { at, subagentSince }: Pick<ReplyTokens, "at" | "subagentSince">,
  ): string | null {
    return (
      this.sessionAt(holds, at) ??
      (subagentSince === null ? null : this.sessionAt(holds, subagentSince))
    );
  }

  public countedSince(
    orgId: string,
    { spaces, now }: { spaces: readonly CostSpace[]; now: Date },
  ): Date {
    const own = spaces.find((space) => space.orgId === orgId);
    const oldest = spaces
      .map(({ countedSince }) => countedSince)
      .toSorted((one, other) => one.getTime() - other.getTime())
      .at(0);
    return (
      own?.countedSince ?? oldest ?? new Date(now.getTime() - COUNTED_BACK_MS)
    );
  }

  private sessionAt(
    holds: readonly ConversationHold[],
    at: Date,
  ): string | null {
    const hold = holds.findLast(
      ({ from, to }) => from <= at && (to === null || at <= to),
    );
    return hold?.sessionId ?? null;
  }
}
