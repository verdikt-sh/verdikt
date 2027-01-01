import { Injectable } from "@nestjs/common";
import type { ServerConversationCopy } from "@repo/core/modules/server/domain/server/server-answer.types";

export interface WantedConversation {
  conversationId: string;
  largestBytes: number;
  preferredId: string | null;
  onlyId: string | null;
}

@Injectable()
export class ServerCopyDomainService {
  public of(
    { conversationId, largestBytes, preferredId, onlyId }: WantedConversation,
    copies: readonly ServerConversationCopy[],
  ): ServerConversationCopy | "not-kept" | "pruned" | "too-large" {
    const received = copies.filter(
      (copy) =>
        copy.conversationId === conversationId &&
        copy.chunks > 0 &&
        (onlyId === null || copy.id === onlyId),
    );
    const complete = received.filter((copy) => copy.complete);
    const whole =
      complete.find(({ id }) => id === preferredId) ??
      complete.toSorted((one, other) => this.longestFirst(one, other)).at(0) ??
      null;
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
