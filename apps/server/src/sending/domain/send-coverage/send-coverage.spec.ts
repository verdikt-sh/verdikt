import { describe, expect, it } from "vitest";

import { coverageOfMember, type ReportedSend } from "./send-coverage";

function loadCoverage(sends: readonly boolean[]) {
  const reports = sends.map((isSent): ReportedSend => {
    return { kind: "load", sends: isSent };
  });
  return coverageOfMember(reports).find(({ kind }) => kind === "load")
    ?.coverage;
}

describe("coverageOfMember", () => {
  it("says that a member sends when every device that reported does", () => {
    expect(loadCoverage([true, true])).toBe("sends");
  });

  it("says that a member does not when one of their devices does not", () => {
    expect(loadCoverage([true, false])).toBe("does-not");
  });

  it("does not take silence for a refusal", () => {
    expect(loadCoverage([])).toBe("not-known");
  });
});
