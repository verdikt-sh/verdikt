import { Injectable } from "@nestjs/common";
import type { ServerConversationCopy } from "@repo/core/modules/server/domain/server/server-answer.types";

export interface WantedConversation {
  conversationId: string;
  largestBytes: number;
}

@Injectable()
export class ServerCopyDomainService {
  public of(
    { conversationId, largestBytes }: WantedConversation,
    copies: readonly ServerConversationCopy[],
  ): ServerConversationCopy | "not-kept" | "pruned" | "too-large" {
    const received = copies.filter(
      (copy) => copy.conversationId === conversationId && copy.chunks > 0,
    );
    const whole =
      received
        .filter(({ complete }) => complete)
        .toSorted((one, other) => this.longestFirst(one, other))
        .at(0) ?? null;
    if (whole === null) {
      return received.length > 0 ? "pruned" : "not-kept";
    }
    return whole.bytes > largestBytes ? "too-large" : whole;
  }

  private longestFirst(
    one: ServerConversationCopy,
    other: ServerConversationCopy,
  ): number {
    return (
      other.bytes - one.bytes ||
      Date.parse(other.updatedAt) - Date.parse(one.updatedAt) ||
      (one.id < other.id ? 1 : -1)
    );
  }
}
