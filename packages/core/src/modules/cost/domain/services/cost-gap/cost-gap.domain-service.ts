import { Injectable } from "@nestjs/common";
import type {
  HeardSession,
  ReadConversation,
  UncountedTime,
  UntoldReason,
} from "@repo/core/modules/cost/domain/cost-gap/cost-gap.types";

const END_HEARD_WITHIN_MS = 30_000;

function latest(...dates: readonly (Date | null)[]): Date {
  return new Date(Math.max(...dates.map((date) => date?.getTime() ?? 0)));
}

function earliest(one: Date, other: Date | null): Date {
  return other !== null && other < one ? other : one;
}

@Injectable()
export class CostGapDomainService {
  public gapsOf(
    sessions: readonly HeardSession[],
    conversation: ReadConversation,
  ): UncountedTime[] {
    const inTurn = sessions.toSorted(
      (one, other) => one.startedAt.getTime() - other.startedAt.getTime(),
    );
    return inTurn.flatMap((session) => {
      const gap =
        conversation.untold === null
          ? (this.unread(session, conversation) ??
            this.silent(session, conversation))
          : this.untold(session, conversation);
      return gap === null || gap.to < session.countedSince ? [] : [gap];
    });
  }

  private untold(
    session: HeardSession,
    { untold, readAt }: ReadConversation,
  ): UncountedTime | null {
    const { sessionId, startedAt, lastReplyAt, counted, countedSince, gap } =
      session;
    const repliedAt =
      lastReplyAt === "unknown" ? session.lastActiveAt : lastReplyAt;
    if (untold === null) {
      return null;
    }
    if (repliedAt === "never" || (readAt !== null && repliedAt <= readAt)) {
      return this.stillOpen(session, untold);
    }
    return {
      sessionId,
      reason: untold,
      missing: counted ? "part" : "all",
      from: earliest(
        latest(startedAt, countedSince, counted ? readAt : null),
        gap?.from ?? null,
      ),
      to: latest(repliedAt, gap?.to ?? null),
      agentVersion: gap?.agentVersion ?? null,
    };
  }

  private unread(
    session: HeardSession,
    { unread, holds }: ReadConversation,
  ): UncountedTime | null {
    if (unread === null) {
      return null;
    }
    const times = holds.flatMap((hold, index) => {
      const next = holds[index + 1]?.from ?? null;
      const from = latest(hold.from, unread.from, session.countedSince);
      const until = earliest(unread.to ?? session.lastActiveAt, next);
      const to = earliest(until, hold.to);
      return hold.sessionId !== session.sessionId ||
        from > to ||
        (next !== null && from >= next)
        ? []
        : [{ from, to }];
    });
    const from = times.at(0)?.from ?? null;
    const to = times.at(-1)?.to ?? null;
    return from === null || to === null
      ? null
      : {
          sessionId: session.sessionId,
          reason: "format-unknown",
          missing: session.counted ? "part" : "all",
          from,
          to,
          agentVersion: unread.agentVersion,
        };
  }

  private silent(
    session: HeardSession,
    { lastToldAt }: ReadConversation,
  ): UncountedTime | null {
    const { sessionId, startedAt, lastReplyAt, lastEndAt, countedSince, gap } =
      session;
    const toldAt = session.counted ? lastToldAt : null;
    if (lastReplyAt === "never" || lastReplyAt === "unknown") {
      return toldAt !== null && gap !== null && toldAt > gap.from
        ? null
        : this.stillOpen(session, "format-unknown");
    }
    if (toldAt !== null && !this.endedWellAfter(toldAt, lastEndAt)) {
      return null;
    }
    return {
      sessionId,
      reason: "format-unknown",
      missing: session.counted ? "part" : "all",
      from: latest(startedAt, countedSince, toldAt),
      to: lastReplyAt,
      agentVersion: null,
    };
  }

  private endedWellAfter(toldAt: Date, endAt: Date | null): boolean {
    return (
      endAt !== null && endAt.getTime() - toldAt.getTime() > END_HEARD_WITHIN_MS
    );
  }

  private stillOpen(
    { sessionId, counted, gap }: HeardSession,
    reason: UntoldReason | "format-unknown",
  ): UncountedTime | null {
    return gap === null
      ? null
      : { ...gap, sessionId, reason, missing: counted ? "part" : "all" };
  }
}
