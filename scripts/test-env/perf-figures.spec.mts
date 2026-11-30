import assert from "node:assert/strict";
import { existsSync, mkdtempSync, readdirSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

import { recordPerfFigure } from "./perf-figures.mts";

function figuresIn(folder: string): unknown[] {
  return readdirSync(folder).flatMap((file) =>
    readFileSync(join(folder, file), "utf8")
      .split("\n")
      .filter((line) => line !== "")
      .map((line): unknown => JSON.parse(line)),
  );
}

test("appends each figure as one JSON line to a file of this process, in ms by default", () => {
  const folder = join(mkdtempSync(join(tmpdir(), "perf-figures-")), "figures");
  const env = { VERDIKT_PERF_FIGURES: folder };

  recordPerfFigure({ name: "Open (p95)", value: 120.5, budget: 200 }, env);
  recordPerfFigure(
    { name: "Memory", value: 300, budget: 330, unit: "MB" },
    env,
  );

  assert.deepEqual(readdirSync(folder), [`${String(process.pid)}.jsonl`]);
  assert.deepEqual(figuresIn(folder), [
    { name: "Open (p95)", unit: "ms", value: 120.5, budget: 200 },
    { name: "Memory", unit: "MB", value: 300, budget: 330 },
  ]);
});

test("does nothing when the variable is unset or empty", () => {
  const folder = join(mkdtempSync(join(tmpdir(), "perf-figures-")), "figures");

  recordPerfFigure({ name: "Open", value: 1, budget: 2 }, {});
  recordPerfFigure(
    { name: "Open", value: 1, budget: 2 },
    {
      VERDIKT_PERF_FIGURES: "",
    },
  );

  assert.equal(existsSync(folder), false);
});

test("leaves out a figure that is not a finite number, or is below zero, as a probe that found nothing returns", () => {
  const folder = join(mkdtempSync(join(tmpdir(), "perf-figures-")), "figures");
  const env = { VERDIKT_PERF_FIGURES: folder };

  recordPerfFigure({ name: "Empty series", value: Infinity, budget: 2 }, env);
  recordPerfFigure({ name: "Not found", value: -1, budget: 2 }, env);
  recordPerfFigure({ name: "Kept", value: 1, budget: 2 }, env);

  assert.deepEqual(figuresIn(folder), [
    { name: "Kept", unit: "ms", value: 1, budget: 2 },
  ]);
});
