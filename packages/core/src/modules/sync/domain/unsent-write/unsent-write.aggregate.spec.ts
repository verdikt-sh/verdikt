import {
  type UnsentFailure,
  UnsentWriteAggregate,
} from "@repo/core/modules/sync/domain/unsent-write/unsent-write.aggregate";
import { describe, expect, it } from "vitest";

const START = new Date("2026-11-14T10:00:00.000Z");
const SECOND_MS = 1_000;

function after(ms: number): Date {
  return new Date(START.getTime() + ms);
}

function failed(changes: Partial<UnsentFailure> = {}): UnsentWriteAggregate {
  return UnsentWriteAggregate.fail(
    {
      orgId: "org-1",
      name: "comment.save",
      rowId: "comment-1",
      owner: "alex",
      revision: 3,
      rowUpdatedAt: START,
    },
    {
      reason: "server-error",
      at: START,
      random: 0.5,
      shownBefore: false,
      ...changes,
    },
  );
}

describe("UnsentWriteAggregate", () => {
  it("is due once its wait is over, and not before", () => {
    const unsent = failed();

    expect(unsent.nextAttemptAt).toEqual(after(5 * SECOND_MS));
    expect(unsent.isDue(after(5 * SECOND_MS - 1))).toBe(false);
    expect(unsent.isDue(after(5 * SECOND_MS))).toBe(true);
  });

  it("is due when the clock went back so far that its wait means nothing", () => {
    expect(failed().isDue(after(-24 * 3_600 * SECOND_MS))).toBe(true);
  });

  it("shows a failure that may pass only after three tries and one minute", () => {
    const quick = failed();
    for (const seconds of [5, 15, 30]) {
      quick.failedAgain({
        reason: "server-error",
        at: after(seconds * SECOND_MS),
        random: 0.5,
      });
    }
    expect(quick.shown).toBe(false);

    quick.failedAgain({
      reason: "timeout",
      at: after(60 * SECOND_MS),
      random: 0.5,
    });
    expect([quick.shown, quick.reason]).toEqual([true, "timeout"]);
  });

  it("shows at once, and never tries alone, a refusal only a change can settle", () => {
    const unsent = failed({ reason: "not-owner" });

    expect([unsent.shown, unsent.retriesAlone]).toEqual([true, false]);
    expect(unsent.nextAttemptAt).toBeNull();
    expect(unsent.isDue(after(3_600 * SECOND_MS))).toBe(false);

    unsent.retryNow(after(SECOND_MS));
    expect(unsent.isDue(after(SECOND_MS))).toBe(true);
  });

  it("stays shown when a newer revision of a shown write fails too", () => {
    expect(failed({ shownBefore: true }).shown).toBe(true);
  });

  it("starts over once the server is out of trouble, except for a refusal only a change can settle", () => {
    const retried = failed();
    const refused = failed({ reason: "invalid" });
    retried.startOver(after(SECOND_MS));
    refused.startOver(after(SECOND_MS));

    expect([retried.attempts, retried.isDue(after(SECOND_MS))]).toEqual([
      0,
      true,
    ]);
    expect(retried.firstFailedAt).toEqual(after(SECOND_MS));
    expect([refused.attempts, refused.nextAttemptAt]).toEqual([1, null]);
  });

  it("keeps what an overtaken write said beside the write itself, and tries it no more", () => {
    const refused = { id: "comment-1", updatedAt: START.toISOString() };

    const overtaken = failed({ reason: "invalid" }).overtakenBy(
      after(SECOND_MS),
      refused,
    );
    overtaken.retryNow(after(SECOND_MS));

    expect(overtaken).toMatchObject({
      id: "org-1:comment.save:comment-1:overtaken",
      reason: "overtaken",
      overtaken: refused,
      shown: true,
      retryable: false,
      nextAttemptAt: null,
      firstFailedAt: START,
    });
  });
});
