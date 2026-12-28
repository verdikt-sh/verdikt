import { ClientNumberClue } from "@repo/core/modules/sync/domain/services/server-rollback/clues/client-number-clue.domain-service";
import type { RollbackEvidence } from "@repo/core/modules/sync/domain/services/server-rollback/rollback-clue.types";
import { describe, expect, it } from "vitest";

const NOTHING_TOLD: RollbackEvidence["answer"] = {
  lastMutationId: null,
  reached: null,
  follows: null,
};

describe("ClientNumberClue", () => {
  it.each([
    [
      "betrays a server that knows fewer changes than it answered",
      { answer: { lastMutationId: 5 }, betrayed: true },
    ],
    [
      "trusts a server that knows as many",
      { answer: { lastMutationId: 6 }, betrayed: false },
    ],
    [
      "trusts a server that knows more, as after the device itself was restored",
      { answer: { lastMutationId: 9 }, betrayed: false },
    ],
    ["says nothing without the number", { answer: {}, betrayed: false }],
  ])("%s", (_name, { answer, betrayed }) => {
    expect(
      new ClientNumberClue().betrays({
        known: { lastMutationId: 6, cursor: 40 },
        answer: { ...NOTHING_TOLD, ...answer },
      }),
    ).toBe(betrayed);
  });
});
