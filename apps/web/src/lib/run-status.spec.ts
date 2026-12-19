import { describe, expect, it } from "vitest";

import { stepPlace } from "~/lib/run-status";

describe("stepPlace", () => {
  it("counts the step a run has reached from one", () => {
    expect(stepPlace(1, 8)).toBe("step 2 of 8");
  });

  it("stays on the last step once the run went past it", () => {
    expect(stepPlace(8, 8)).toBe("step 8 of 8");
  });

  it("writes large counts the way the app writes numbers", () => {
    expect(stepPlace(1233, 1500)).toBe("step 1,234 of 1,500");
  });
});
