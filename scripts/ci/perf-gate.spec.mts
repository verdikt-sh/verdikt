import assert from "node:assert/strict";
import { test } from "node:test";

import { measureDue, type Night } from "./perf-gate.mts";

const SHA = "1c15e31b";

function historyOf(commit: string, group = "Desktop times"): string {
  const bench = {
    name: "boot",
    unit: "ms",
    value: 9,
    extra: JSON.stringify({ group }),
  };
  const runs = [{ commit: { id: commit }, benches: [bench] }];
  return `window.BENCHMARK_DATA = ${JSON.stringify({ entries: { Verdikt: runs } })}`;
}

function due(change: Partial<Night> = {}): boolean {
  const night = { event: "schedule", sha: SHA, noRunner: false, history: "" };
  return measureDue({ ...night, ...change }).due;
}

test("the night measures a commit without figures, and skips one that has them", () => {
  assert.equal(due({ history: historyOf("ec485302") }), true);
  assert.equal(due({ history: historyOf(SHA) }), false);
});

test("a commit recorded without the figures of macOS is measured again", () => {
  assert.equal(due({ history: historyOf(SHA, "Sizes") }), true);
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

    assert.equal(measureDue(night).due, false);
    assert.match(measureDue(night).why, /^No macOS machine took the job/u);
  }
});
