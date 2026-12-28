import assert from "node:assert/strict";
import { test } from "node:test";

import { measures, type Night } from "./perf-gate.mts";

const SHA = "1c15e31b";

function historyOf(...commits: string[]): string {
  const runs = commits.map((id) => ({ commit: { id }, benches: [] }));
  return `window.BENCHMARK_DATA = ${JSON.stringify({ entries: { Verdikt: runs } })}`;
}

function due(change: Partial<Night> = {}): boolean {
  const night = { event: "schedule", sha: SHA, noRunner: false, history: "" };
  return measures({ ...night, ...change }).due;
}

test("the night measures a commit without figures, and skips one that has them", () => {
  assert.equal(due({ history: historyOf("ec485302") }), true);
  assert.equal(due({ history: historyOf(SHA, "ec485302") }), false);
});

test("a run by hand measures again", () => {
  const history = historyOf(SHA);

  assert.equal(due({ event: "workflow_dispatch", history }), true);
});

test("a history that is missing or unreadable skips nothing", () => {
  assert.equal(due({ history: "" }), true);
  assert.equal(due({ history: "window.BENCHMARK_DATA = {" }), true);
});

test("once no machine took the job, nothing is measured, and it says so", () => {
  for (const event of ["schedule", "workflow_dispatch"]) {
    const night = { event, sha: SHA, noRunner: true, history: "" };

    assert.equal(measures(night).due, false);
    assert.match(measures(night).why, /^No macOS machine took the job/u);
  }
});
