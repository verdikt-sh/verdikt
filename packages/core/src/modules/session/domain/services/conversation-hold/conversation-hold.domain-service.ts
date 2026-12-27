import { Injectable } from "@nestjs/common";
import type {
  ConversationHold,
  SessionConversationPlace,
} from "@repo/core/modules/session/domain/session/session.types";

export interface HeardMoment {
  conversationId: string;
  at: Date;
  tells: "prompt" | "work" | "clear" | "end";
}

const LAST_REPLY_WITHIN_MS = 30_000;

function isEnd({ tells }: HeardMoment): boolean {
  return tells === "end" || tells === "clear";
}

@Injectable()
export class ConversationHoldDomainService {
  public holdsOf(
    place: SessionConversationPlace,
    heard: readonly HeardMoment[],
  ): ConversationHold[] {
    const { sessionId, conversationId } = place;
    const moments = heard.toSorted(
      (one, other) => one.at.getTime() - other.at.getTime(),
    );
    const begunAt = this.begunAt(place, moments);
    const promptedAt = moments
      .filter(
        (moment) =>
          moment.conversationId === conversationId && moment.tells === "prompt",
      )
      .map(({ at }) => at);
    const endedAt = this.endsOf(conversationId, moments);
    return [...(begunAt === null ? [] : [begunAt]), ...promptedAt].map(
      (from) => {
        const end = endedAt.find((at) => at > from) ?? null;
        const to =
          end === null ? null : new Date(end.getTime() + LAST_REPLY_WITHIN_MS);
        return { sessionId, conversationId, from, to };
      },
    );
  }

  private begunAt(
    { conversationId, startedAt }: SessionConversationPlace,
    moments: readonly HeardMoment[],
  ): Date | null {
    const first = moments.findIndex(
      (moment) => moment.conversationId === conversationId,
    );
    if (first <= 0) {
      return startedAt;
    }
    const left = moments.slice(0, first).findLast((moment) => isEnd(moment));
    return left?.tells === "clear" ? left.at : null;
  }

  private endsOf(
    conversationId: string,
    moments: readonly HeardMoment[],
  ): Date[] {
    const ends: Date[] = [];
    let end: Date | null = null;
    let isIn = false;
    for (const moment of moments) {
      const isHere = moment.conversationId === conversationId;
      if (isHere ? isEnd(moment) : isIn) {
        end ??= moment.at;
      } else if (isHere) {
        if (end !== null && moment.tells === "prompt") {
          ends.push(end);
        }
        end = null;
      }
      isIn = isHere;
    }
    return end === null ? ends : [...ends, end];
  }
}
