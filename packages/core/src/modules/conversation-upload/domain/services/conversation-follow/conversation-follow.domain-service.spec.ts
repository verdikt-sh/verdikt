import {
  CONVERSATION_TAIL_BYTES,
  ConversationFollowDomainService,
} from "@repo/core/modules/conversation-upload/domain/services/conversation-follow/conversation-follow.domain-service";
import { describe, expect, it } from "vitest";

const MIB = 1024 * 1024;

const TAIL = { start: 36, hash: "hash of bytes 36 to 100" };

const LIMITS = { copyLargestBytes: 256 * MIB, chunkLargestBytes: MIB };

function sized(size: number) {
  return { size, tailHash: null, limits: LIMITS };
}

describe("ConversationFollowDomainService", () => {
  const follow = new ConversationFollowDomainService();

  it("sends what the file added, one chunk of at most 1 MiB at a time", () => {
    expect(
      follow.next(
        { offset: 0, pendingEnd: null, tail: null },
        sized(2.5 * MIB),
      ),
    ).toEqual({
      kind: "send",
      start: 0,
      end: MIB,
    });
    expect(
      follow.next(
        { offset: 2 * MIB, pendingEnd: null, tail: null },
        sized(2.5 * MIB),
      ),
    ).toEqual({ kind: "send", start: 2 * MIB, end: 2.5 * MIB });
  });

  it("is caught up when the file did not grow", () => {
    expect(
      follow.next({ offset: 100, pendingEnd: null, tail: null }, sized(100)),
    ).toEqual({
      kind: "caught-up",
    });
  });

  it("sends a pending range again as it was, even when the file grew", () => {
    expect(
      follow.next({ offset: 100, pendingEnd: 150, tail: null }, sized(5 * MIB)),
    ).toEqual({
      kind: "send",
      start: 100,
      end: 150,
    });
  });

  it("calls a file shorter than what was sent or is pending rewritten", () => {
    expect(
      follow.next({ offset: 100, pendingEnd: null, tail: null }, sized(99)),
    ).toEqual({
      kind: "rewritten",
    });
    expect(
      follow.next({ offset: 100, pendingEnd: 150, tail: null }, sized(120)),
    ).toEqual({
      kind: "rewritten",
    });
  });

  it("calls a file whose last bytes sent no longer match rewritten, and goes on when they do", () => {
    const position = { offset: 100, pendingEnd: null, tail: TAIL };

    expect(
      follow.next(position, { size: 150, tailHash: "other", limits: LIMITS }),
    ).toEqual({
      kind: "rewritten",
    });
    expect(
      follow.next(position, { size: 150, tailHash: TAIL.hash, limits: LIMITS }),
    ).toEqual({
      kind: "send",
      start: 100,
      end: 150,
    });
  });

  it("checks the tail sent last against the file, unless the file is shorter than what was sent", () => {
    const position = { offset: 100, pendingEnd: null, tail: TAIL };

    expect(follow.tailToCheck(position, 150)).toEqual({ start: 36, end: 100 });
    expect(follow.tailToCheck(position, 99)).toBeNull();
    expect(follow.tailToCheck({ ...position, tail: null }, 150)).toBeNull();
  });

  it("calls a file over 256 MiB too large, and one of 256 MiB not", () => {
    expect(
      follow.next(
        { offset: 0, pendingEnd: null, tail: null },
        sized(256 * MIB + 1),
      ),
    ).toEqual({ kind: "too-large" });
    expect(
      follow.next(
        { offset: 256 * MIB, pendingEnd: null, tail: null },
        sized(256 * MIB),
      ),
    ).toEqual({ kind: "caught-up" });
  });

  it("keeps the last 64 KiB before an end as the tail, or less near the start", () => {
    expect(follow.tailBefore(MIB)).toEqual({
      start: MIB - CONVERSATION_TAIL_BYTES,
      end: MIB,
    });
    expect(follow.tailBefore(100)).toEqual({ start: 0, end: 100 });
  });
});
