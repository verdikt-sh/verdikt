import { Injectable } from "@nestjs/common";
import { REASONS_OF_THE_PROOF } from "@repo/core/modules/storage-move/domain/storage-move/reason-facts.catalog";
import { DAY_MS } from "@repo/core/modules/storage-move/domain/storage-move/storage-move.aggregate";
import type {
  MoveFacts,
  MoveReason,
  StandingFacts,
} from "@repo/core/modules/storage-move/domain/storage-move/storage-move.types";

export const KEPT_AFTER_LEAVING_MS = 30 * DAY_MS;

export interface MoveCheck<Facts> {
  reason: MoveReason;
  holds: (facts: Facts) => boolean;
}

const STANDING_CHECKS: readonly MoveCheck<StandingFacts>[] = [
  {
    reason: "open",
    holds: ({ isArchived, isRunning }) => isArchived && !isRunning,
  },
  { reason: "personal", holds: ({ isPersonal }) => !isPersonal },
  {
    reason: "agent-cannot-continue",
    holds: ({ agentContinues }) => agentContinues,
  },
  { reason: "sending-off", holds: ({ sends }) => sends },
  { reason: "rest-off", holds: ({ sendsRest }) => sendsRest },
  { reason: "unreachable", holds: ({ isReachable }) => isReachable },
  {
    reason: "not-kept-by-server",
    holds: ({ isKeptByServer }) => isKeptByServer,
  },
  {
    reason: "about-to-be-deleted",
    holds: ({ serverDeletesAt, leavesAt }) =>
      serverDeletesAt === null ||
      serverDeletesAt > leavesAt + KEPT_AFTER_LEAVING_MS,
  },
];

function isNotRefusedFor(reason: MoveReason): MoveCheck<MoveFacts> {
  return {
    reason,
    holds: ({ outcome }) =>
      outcome.kind === "proven" || outcome.reason !== reason,
  };
}

const PROOF_CHECKS: readonly MoveCheck<MoveFacts>[] =
  REASONS_OF_THE_PROOF.map(isNotRefusedFor);

@Injectable()
export class MoveChecksDomainService {
  public standing(facts: StandingFacts): MoveReason | null {
    return this.firstBroken(this.standingChecks(), facts);
  }

  public proven(facts: MoveFacts): MoveReason | null {
    return this.standing(facts) ?? this.firstBroken(this.proofChecks(), facts);
  }

  public isOnlyKnownByProof(asked: MoveReason): boolean {
    return (
      REASONS_OF_THE_PROOF.includes(asked) &&
      !this.standingChecks().some(({ reason }) => reason === asked)
    );
  }

  protected standingChecks(): readonly MoveCheck<StandingFacts>[] {
    return STANDING_CHECKS;
  }

  protected proofChecks(): readonly MoveCheck<MoveFacts>[] {
    return PROOF_CHECKS;
  }

  private firstBroken<Facts>(
    checks: readonly MoveCheck<Facts>[],
    facts: Facts,
  ): MoveReason | null {
    return checks.find(({ holds }) => !holds(facts))?.reason ?? null;
  }
}
