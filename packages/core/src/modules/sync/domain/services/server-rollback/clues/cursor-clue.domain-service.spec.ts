import { CursorClue } from "@repo/core/modules/sync/domain/services/server-rollback/clues/cursor-clue.domain-service";
import type { RollbackEvidence } from "@repo/core/modules/sync/domain/services/server-rollback/rollback-clue.types";
import { describe, expect, it } from "vitest";

const NOTHING_TOLD: RollbackEvidence["answer"] = {
  lastMutationId: null,
  reached: null,
  follows: null,
};

describe("CursorClue", () => {
  it.each([
    [
      "betrays a server that reached less than the cursor",
      { answer: { reached: 39 }, betrayed: true },
    ],
    [
      "trusts a server that reached the cursor",
      { answer: { reached: 40 }, betrayed: false },
    ],
    [
      "trusts a server that went on",
      { answer: { reached: 41 }, betrayed: false },
    ],
    [
      "says nothing without the number reached",
      { answer: {}, betrayed: false },
    ],
  ])("%s", (_name, { answer, betrayed }) => {
    expect(
      new CursorClue().betrays({
        known: { lastMutationId: 6, cursor: 40 },
        answer: { ...NOTHING_TOLD, ...answer },
      }),
    ).toBe(betrayed);
  });
});
