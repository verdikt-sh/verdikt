import { EpochClue } from "@repo/core/modules/sync/domain/services/server-rollback/clues/epoch-clue.domain-service";
import type { RollbackEvidence } from "@repo/core/modules/sync/domain/services/server-rollback/rollback-clue.types";
import { describe, expect, it } from "vitest";

const NOTHING_TOLD: RollbackEvidence["answer"] = {
  lastMutationId: null,
  reached: null,
  follows: null,
};

describe("EpochClue", () => {
  it.each([
    [
      "betrays a server that does not follow the epoch seen",
      { answer: { follows: false }, betrayed: true },
    ],
    [
      "trusts a server that follows it",
      { answer: { follows: true }, betrayed: false },
    ],
    ["says nothing of an older server", { answer: {}, betrayed: false }],
  ])("%s", (_name, { answer, betrayed }) => {
    expect(
      new EpochClue().betrays({
        known: { lastMutationId: 6, cursor: 40 },
        answer: { ...NOTHING_TOLD, ...answer },
      }),
    ).toBe(betrayed);
  });
});
