import { ServerCopyDomainService } from "@repo/core/modules/conversation-download/domain/services/server-copy/server-copy.domain-service";
import { describe, expect, it } from "vitest";

const CONVERSATION = "conversation-1";
const WANTED = {
  conversationId: CONVERSATION,
  largestBytes: 1000,
  preferredId: null,
  onlyId: null,
};

function copyOf(
  id: string,
  {
    minute = 0,
    complete = true,
    chunks = 1,
    bytes = 100,
    conversationId = CONVERSATION,
  },
) {
  return {
    id,
    conversationId,
    sessionId: "session-1",
    chunks,
    bytes,
    complete,
    updatedAt: new Date(Date.UTC(2026, 11, 26, 8, minute)).toISOString(),
  };
}

describe("ServerCopyDomainService", () => {
  const service = new ServerCopyDomainService();

  it("takes the longest copy, since one started anew may have stopped after its first chunk", () => {
    const full = copyOf("a", { minute: 1, bytes: 900 });
    const begun = copyOf("b", { minute: 5, bytes: 10 });

    expect(service.of(WANTED, [begun, full])).toBe(full);
  });

  it("takes the copy this device sent last, though an older one is longer, while it is complete", () => {
    const older = copyOf("a", { bytes: 900 });
    const wanted = { ...WANTED, preferredId: "b" };
    const sent = copyOf("b", { bytes: 10 });
    const pruned = copyOf("b", { bytes: 10, complete: false });

    expect(service.of(wanted, [older, sent])).toBe(sent);
    expect(service.of(wanted, [older, pruned])).toBe(older);
  });

  it("takes, of two copies as long, the one that received something last", () => {
    const copies = [
      copyOf("a", { minute: 1 }),
      copyOf("b", { minute: 5 }),
      copyOf("c", { minute: 3 }),
    ];

    expect(service.of(WANTED, copies)).toBe(copies[1]);
  });

  it("takes the newest of two copies of the same instant", () => {
    const copies = [copyOf("a", {}), copyOf("b", {})];

    expect(service.of(WANTED, copies)).toBe(copies[1]);
  });

  it("passes over a pruned copy when another is complete, and says so when none is", () => {
    const pruned = copyOf("b", { minute: 5, complete: false });
    const whole = copyOf("a", { minute: 1 });

    expect(service.of(WANTED, [pruned, whole])).toBe(whole);
    expect(service.of(WANTED, [pruned])).toBe("pruned");
  });

  it("refuses a copy past the size a conversation can have", () => {
    const huge = copyOf("a", { bytes: WANTED.largestBytes + 1 });

    expect(service.of(WANTED, [huge])).toBe("too-large");
  });

  it("says the server keeps nothing without a copy of that conversation that received something", () => {
    expect(service.of(WANTED, [])).toBe("not-kept");
    expect(
      service.of(WANTED, [
        copyOf("a", { conversationId: "conversation-2" }),
        copyOf("b", { chunks: 0, complete: false }),
      ]),
    ).toBe("not-kept");
  });
});
