import { Injectable } from "@nestjs/common";
import type { ConversationTail } from "@repo/core/modules/conversation-upload/domain/conversation-upload/conversation-upload.types";

export const CONVERSATION_TAIL_BYTES = 64 * 1024;

export interface FollowedPosition {
  offset: number;
  pendingEnd: number | null;
  tail: ConversationTail | null;
}

export interface ConversationFileFacts {
  size: number;
  tailHash: string | null;
}

export interface ConversationLimits {
  copyLargestBytes: number;
  chunkLargestBytes: number;
}

export interface FollowCheck extends ConversationFileFacts {
  limits: ConversationLimits;
}

export interface ByteRange {
  start: number;
  end: number;
}

export type FollowStep =
  | { kind: "caught-up" }
  | { kind: "rewritten" }
  | { kind: "too-large" }
  | ({ kind: "send" } & ByteRange);

@Injectable()
export class ConversationFollowDomainService {
  public tailToCheck(
    { offset, tail }: FollowedPosition,
    size: number,
  ): ByteRange | null {
    return tail === null || size < offset
      ? null
      : { start: tail.start, end: offset };
  }

  public next(
    { offset, pendingEnd, tail }: FollowedPosition,
    { size, tailHash, limits }: FollowCheck,
  ): FollowStep {
    if (size > limits.copyLargestBytes) {
      return { kind: "too-large" };
    }
    if (
      size < (pendingEnd ?? offset) ||
      (tail !== null && tailHash !== tail.hash)
    ) {
      return { kind: "rewritten" };
    }
    if (pendingEnd !== null) {
      return { kind: "send", start: offset, end: pendingEnd };
    }
    if (size === offset) {
      return { kind: "caught-up" };
    }
    return {
      kind: "send",
      start: offset,
      end: Math.min(size, offset + limits.chunkLargestBytes),
    };
  }

  public tailBefore(end: number): ByteRange {
    return { start: Math.max(0, end - CONVERSATION_TAIL_BYTES), end };
  }
}
