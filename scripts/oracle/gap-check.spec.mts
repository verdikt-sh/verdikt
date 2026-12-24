import assert from "node:assert/strict";
import { describe, test } from "node:test";

import { failedSpecsOf } from "./gap-check.mts";

function reportOf(
  results: { name: string; status: string; assertions: string[] }[],
): string {
  return JSON.stringify({
    testResults: results.map(({ name, status, assertions }) => ({
      name,
      status,
      assertionResults: assertions.map((assertion) => ({ status: assertion })),
    })),
  });
}

describe("failedSpecsOf", () => {
  test("names the specs with a failed test", () => {
    const report = reportOf([
      { name: "a.spec.ts", status: "failed", assertions: ["passed", "failed"] },
      { name: "b.spec.ts", status: "passed", assertions: ["passed"] },
    ]);

    assert.deepEqual([...failedSpecsOf(report)], ["a.spec.ts"]);
  });

  test("counts a spec whose worker crashed before its tests ran", () => {
    const report = reportOf([
      {
        name: "a.spec.ts",
        status: "passed",
        assertions: ["pending", "pending"],
      },
    ]);

    assert.deepEqual([...failedSpecsOf(report)], ["a.spec.ts"]);
  });

  test("leaves out a spec whose only unrun tests were skipped on purpose", () => {
    const report = reportOf([
      {
        name: "a.spec.ts",
        status: "passed",
        assertions: ["passed", "skipped"],
      },
    ]);

    assert.deepEqual([...failedSpecsOf(report)], []);
  });
});
