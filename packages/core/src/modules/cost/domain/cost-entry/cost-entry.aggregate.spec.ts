import { CostEntryAggregate } from "@repo/core/modules/cost/domain/cost-entry/cost-entry.aggregate";
import { costPlace, replyTokens } from "@repo/core/test-utils/cost-testing";
import { describe, expect, it } from "vitest";

const TOKENS = {
  input: 10,
  cacheRead: 400,
  cacheWriteShort: 20,
  cacheWriteLong: 50,
  output: 3,
};

function entry(): CostEntryAggregate {
  return CostEntryAggregate.record({
    place: costPlace({ sessionId: "first" }),
    reply: replyTokens({ tokens: TOKENS, promptTokens: 480 }),
  });
}

describe("CostEntryAggregate", () => {
  it("keeps the highest of each count when its reply is read again, never the sum", () => {
    const recorded = entry();

    const raised = recorded.raise(
      "first",
      replyTokens({
        tokens: { ...TOKENS, input: 4, output: 90 },
        promptTokens: 474,
        webSearches: 2,
      }),
    );

    expect(raised).toBe(true);
    expect(recorded.counted).toMatchObject({
      tokens: { ...TOKENS, output: 90 },
      promptTokens: 480,
      webSearches: 2,
    });
  });

  it("does not change when its reply is read again with nothing higher", () => {
    const recorded = entry();

    expect(
      recorded.raise(
        "first",
        replyTokens({ tokens: { ...TOKENS, output: 1 }, promptTokens: 480 }),
      ),
    ).toBe(false);
    expect(recorded.counted.tokens).toEqual(TOKENS);
  });

  it("stays as its first session counted it when another session holds a copy of its reply", () => {
    const recorded = entry();

    expect(
      recorded.raise(
        "second",
        replyTokens({ tokens: { ...TOKENS, output: 90 } }),
      ),
    ).toBe(false);
    expect(recorded.place.sessionId).toBe("first");
    expect(recorded.counted.tokens).toEqual(TOKENS);
  });

  it.each([
    ["2026-12-24T09:00:00.000Z", "2026-12-24T09:00:00.000Z"],
    ["2026-12-24T09:14:59.999Z", "2026-12-24T09:00:00.000Z"],
    ["2026-12-24T09:15:00.000Z", "2026-12-24T09:15:00.000Z"],
    ["2026-12-24T23:59:59.999Z", "2026-12-24T23:45:00.000Z"],
  ])("puts a reply of %s in the slot of %s", (at, slotAt) => {
    const recorded = CostEntryAggregate.record({
      place: costPlace(),
      reply: replyTokens({ at: new Date(at) }),
    });

    expect(recorded.slotAt).toEqual(new Date(slotAt));
  });
});
