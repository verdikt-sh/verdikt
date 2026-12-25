import assert from "node:assert/strict";
import { test } from "node:test";

import { BLOCKING_JOBS, gateProblems } from "./ci-ok.mts";

type Needs = Record<
  string,
  { result: string; outputs: Record<string, string> }
>;

const SKIPPABLE = BLOCKING_JOBS.filter((job) => job !== "plan");

function run({
  results = {},
  skip = "[]",
}: { results?: Record<string, string>; skip?: string } = {}): Needs {
  return Object.fromEntries(
    BLOCKING_JOBS.map((job) => [
      job,
      {
        result: results[job] ?? "success",
        outputs: job === "plan" ? { skip } : {},
      },
    ]),
  );
}

test("the gate passes when every blocking job passed", () => {
  assert.deepEqual(gateProblems(run()), []);
});

for (const job of BLOCKING_JOBS) {
  for (const result of ["failure", "cancelled", "", "anything else"]) {
    test(`the gate refuses ${job} when its result is "${result}", even when the plan leaves it out`, () => {
      const needs = run({
        results: { [job]: result },
        skip: JSON.stringify([job]),
      });

      assert.deepEqual(gateProblems(needs), [`${job}: ${result}`]);
    });
  }

  test(`the gate refuses ${job} skipped by mistake`, () => {
    assert.deepEqual(gateProblems(run({ results: { [job]: "skipped" } })), [
      `${job}: skipped, though the plan does not leave it out`,
    ]);
  });

  test(`the gate refuses a run that says nothing of ${job}`, () => {
    const { [job]: _missing, ...needs } = run();

    assert.deepEqual(gateProblems(needs), [`${job}: no result`]);
  });
}

for (const job of SKIPPABLE) {
  test(`the gate passes when ${job} is skipped as the plan says`, () => {
    const needs = run({
      results: { [job]: "skipped" },
      skip: JSON.stringify([job]),
    });

    assert.deepEqual(gateProblems(needs), []);
  });
}

test("a plan that did not pass excuses no skip", () => {
  for (const result of ["failure", "cancelled", "skipped"]) {
    const needs = run({
      results: { plan: result, unit: "skipped" },
      skip: '["unit","plan"]',
    });

    assert.equal(gateProblems(needs).length, 2, result);
  }
});

test("a plan that names no job excuses no skip", () => {
  const needs = run({ results: { unit: "skipped" }, skip: "" });

  assert.equal(gateProblems(needs).length, 1);
});

test("the gate refuses a job that left its work to a newer commit", () => {
  const needs = run();
  needs["e2e-macos"] = { result: "success", outputs: { replaced: "true" } };

  assert.deepEqual(gateProblems(needs), [
    "e2e-macos: left to a newer commit, so nothing says this one passed",
  ]);

  needs["e2e-macos"].outputs.replaced = "false";
  assert.deepEqual(gateProblems(needs), []);
});

test("the gate names every job that did not pass", () => {
  const needs = run({ results: { unit: "failure", e2e: "cancelled" } });

  assert.deepEqual(gateProblems(needs), ["unit: failure", "e2e: cancelled"]);
});

test("a gate over other jobs refuses each one that did not pass, a skip included", () => {
  const needs = {
    suites: { result: "success", outputs: {} },
    apps: { result: "skipped", outputs: {} },
    e2e: { result: "failure", outputs: {} },
  };

  assert.deepEqual(gateProblems(needs, Object.keys(needs)), [
    "apps: skipped, though the plan does not leave it out",
    "e2e: failure",
  ]);
});
