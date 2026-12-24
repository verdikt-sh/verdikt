import { firstFailure, type Oracle } from "@repo/core/test-utils/oracle";
import * as fc from "fast-check";
import { describe, expect, it } from "vitest";

const CAMPAIGN = { seed: 1, numRuns: 20 };

const COUNTER: Oracle<number> = {
  name: "a counter",
  owns: [],
  laws: [{ id: "echoes", statement: "answers its input", authority: "test" }],
  limits: "none",
  checkpoints: { answer: "echoes" },
  histories: fc.nat(),
  constructed: {},
  model: (history) => [{ checkpoint: "answer", value: history }],
  driver: (history, observe) => {
    observe("answer", history);
  },
  reach: { states: [], classify: () => [] },
  calibrations: [],
};

describe("firstFailure", () => {
  it("finds nothing when every history holds", async () => {
    await expect(
      firstFailure(COUNTER, { ...CAMPAIGN, driver: COUNTER.driver }),
    ).resolves.toBeNull();
  });

  it("names the law a driver breaks", async () => {
    const failure = await firstFailure(COUNTER, {
      ...CAMPAIGN,
      driver: (history, observe) => {
        observe("answer", history + 1);
      },
    });

    expect(failure?.violation.law.id).toBe("echoes");
  });

  it("fails on a violation that vanishes when replayed", async () => {
    let runs = 0;
    const failure = await firstFailure(COUNTER, {
      ...CAMPAIGN,
      driver: (history, observe) => {
        runs += 1;
        observe("answer", runs === 1 ? "wrong" : history);
      },
    });

    expect(failure?.violation.law.id).toBe("same-history-same-observations");
  });

  it("goes on past a law it is told is broken", async () => {
    const failure = await firstFailure(COUNTER, {
      ...CAMPAIGN,
      driver: (_history, observe) => {
        observe("answer", "wrong");
      },
      isKnown: ({ law }) => law.id === "echoes",
    });

    expect(failure).toBeNull();
  });
});
