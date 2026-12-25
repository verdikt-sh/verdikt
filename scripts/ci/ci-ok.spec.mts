import assert from "node:assert/strict";
import { test } from "node:test";

import { BLOCKING_JOBS, gateProblems, jobResults } from "./ci-ok.mts";

const NOTHING_SKIPS: string[] = [];
const MACOS_MAY_SKIP = ["e2e-macos"];
const PASSED = Object.fromEntries(BLOCKING_JOBS.map((job) => [job, "success"]));

test("the gate passes when every blocking job passed", () => {
  assert.deepEqual(gateProblems(PASSED, NOTHING_SKIPS), []);
  assert.deepEqual(gateProblems(PASSED, MACOS_MAY_SKIP), []);
});

for (const job of BLOCKING_JOBS) {
  for (const result of ["failure", "cancelled", "", "anything else"]) {
    test(`the gate refuses ${job} when its result is "${result}", even when it may be skipped`, () => {
      const results = { ...PASSED, [job]: result };

      assert.deepEqual(gateProblems(results, NOTHING_SKIPS), [
        `${job}: ${result}`,
      ]);
      assert.deepEqual(gateProblems(results, [job]), [`${job}: ${result}`]);
    });
  }

  test(`the gate refuses ${job} skipped by mistake, and passes when it was meant to be skipped`, () => {
    const results = { ...PASSED, [job]: "skipped" };

    assert.deepEqual(gateProblems(results, NOTHING_SKIPS), [
      `${job}: skipped, though this run needed it`,
    ]);
    assert.deepEqual(gateProblems(results, [job]), []);
  });

  test(`the gate refuses a run that says nothing of ${job}`, () => {
    const { [job]: _missing, ...results } = PASSED;

    assert.deepEqual(gateProblems(results, [job]), [`${job}: no result`]);
  });
}

test("the gate names every job that did not pass", () => {
  const results = { ...PASSED, unit: "failure", e2e: "cancelled" };

  assert.deepEqual(gateProblems(results, NOTHING_SKIPS), [
    "unit: failure",
    "e2e: cancelled",
  ]);
});

test("the results are read from the needs of the workflow, a job without one left out", () => {
  const needs = JSON.stringify({
    lint: { result: "success", outputs: {} },
    unit: { outputs: {} },
    e2e: null,
  });

  assert.deepEqual(jobResults(needs), { lint: "success" });
  assert.throws(() => jobResults(""));
});
