import assert from "node:assert/strict";
import { test } from "node:test";

import {
  benchmarkOf,
  compare,
  figureOfEntry,
  lastRecorded,
  recordedFigures,
  sizeFigures,
} from "./benchmark.mts";
import { formatValue, reportMarkdown } from "./report.mts";

test("reads size-limit's checks as sizes in bytes, leaving out any limit", () => {
  const figures = sizeFigures([
    { name: "initial JS", size: 123_456, passed: true, sizeLimit: 240_000 },
    { name: "broken", passed: false },
  ]);

  assert.deepEqual(figures, [
    {
      name: "initial JS (gzip)",
      unit: "bytes",
      value: 123_456,
      group: "Sizes",
    },
  ]);
});

test("reads the recorded figures line by line, skipping a torn or empty line", () => {
  const figures = recordedFigures(
    [
      '{"name":"Task switch (p99)","unit":"ms","value":42}',
      '{"name":"Torn',
      "",
      '{"name":"Memory","unit":"MB","value":300}',
    ].join("\n"),
    "Desktop times",
  );

  assert.deepEqual(
    figures.map(({ name, group }) => [name, group]),
    [
      ["Task switch (p99)", "Desktop times"],
      ["Memory", "Desktop times"],
    ],
  );
});

test("orders sizes, desktop times and the server first, keeps the worst value of a figure recorded twice and carries its group in extra", () => {
  const benchmark = benchmarkOf([
    { name: "B", unit: "ms", value: 10, group: "Server" },
    { name: "C", unit: "bytes", value: 1, group: "Sizes" },
    { name: "A", unit: "ms", value: 30, group: "Desktop times" },
    { name: "A", unit: "ms", value: 40, group: "Desktop times" },
    { name: "A", unit: "ms", value: 35, group: "Desktop times" },
  ]);

  assert.deepEqual(benchmark, [
    {
      name: "C",
      unit: "bytes",
      value: 1,
      extra: '{"group":"Sizes"}',
    },
    {
      name: "A",
      unit: "ms",
      value: 40,
      extra: '{"group":"Desktop times"}',
    },
    {
      name: "B",
      unit: "ms",
      value: 10,
      extra: '{"group":"Server"}',
    },
  ]);
});

test("reads an old entry's group and leaves out the budget it carries in extra", () => {
  assert.deepEqual(
    figureOfEntry({
      name: "Open",
      unit: "ms",
      value: 1,
      extra: '{"group":"Desktop times","budget":200}',
    }),
    { name: "Open", unit: "ms", value: 1, group: "Desktop times" },
  );
});

test("files an old entry without extra under sizes when it is in bytes", () => {
  assert.deepEqual(
    figureOfEntry({ name: "initial JS (gzip)", unit: "bytes", value: 1 }),
    {
      name: "initial JS (gzip)",
      unit: "bytes",
      value: 1,
      group: "Sizes",
    },
  );
});

test("takes the baseline from the last run of the history file", () => {
  const dataJs = `window.BENCHMARK_DATA = ${JSON.stringify({
    entries: {
      Verdikt: [
        { benches: [{ name: "A", unit: "ms", value: 1 }] },
        { benches: [{ name: "A", unit: "ms", value: 2 }] },
      ],
    },
  })}`;

  assert.deepEqual(
    lastRecorded(dataJs, "Verdikt").map(({ value }) => value),
    [2],
  );
  assert.deepEqual(lastRecorded("not a history", "Verdikt"), []);
});

test("marks a size past 1 % of growth and a time past 20 % as worse", () => {
  const comparisons = compare(
    benchmarkOf([
      { name: "JS", unit: "bytes", value: 102, group: "Sizes" },
      {
        name: "CSS",
        unit: "bytes",
        value: 100.5,
        group: "Sizes",
      },
      { name: "Open", unit: "ms", value: 119, group: "Desktop" },
      { name: "Echo", unit: "ms", value: 121, group: "Desktop" },
      { name: "New", unit: "ms", value: 5, group: "Desktop" },
    ]),
    [
      { name: "JS", unit: "bytes", value: 100, group: "Sizes" },
      { name: "CSS", unit: "bytes", value: 100, group: "Sizes" },
      { name: "Open", unit: "ms", value: 100, group: "Desktop" },
      { name: "Echo", unit: "ms", value: 100, group: "Desktop" },
    ],
  );

  assert.deepEqual(
    comparisons.map(({ figure, worse, main }) => [figure.name, worse, main]),
    [
      ["CSS", false, 100],
      ["JS", true, 100],
      ["Echo", true, 100],
      ["New", false, null],
      ["Open", false, 100],
    ],
  );
});

test("writes a comment with one table per group, no budget column, the worse figures named above, and the jobs' results", () => {
  const comparisons = compare(
    benchmarkOf([
      {
        name: "JS",
        unit: "bytes",
        value: 120_000,
        group: "Sizes",
      },
      {
        name: "Open",
        unit: "ms",
        value: 150,
        group: "Desktop times",
      },
    ]),
    [
      {
        name: "JS",
        unit: "bytes",
        value: 100_000,
        group: "Sizes",
      },
      {
        name: "Open",
        unit: "ms",
        value: 140,
        group: "Desktop times",
      },
    ],
  );

  const markdown = reportMarkdown({
    comparisons,
    outcomes: [
      { label: "`pnpm perf`, macOS", result: "success" },
      { label: "Server boot", result: "skipped" },
    ],
    sha: "abc123",
    runUrl: "https://example.test/run",
  });

  assert.ok(markdown.startsWith("<!-- verdikt-perf -->\n"));
  assert.match(
    markdown,
    /compared with the last figures of `main`\. Nothing here blocks\./u,
  );
  assert.doesNotMatch(markdown, /budget/iu);
  assert.doesNotMatch(markdown, /not measured/u);
  assert.match(
    markdown,
    /\*\*Worse than `main` beyond noise:\*\* JS \(\+20 %\)\./u,
  );
  assert.match(markdown, /#### Sizes[\s\S]*#### Desktop times/u);
  assert.match(
    markdown,
    /#### Sizes\n\n\| Measure \| This change \| `main` \| Change \| \|\n/u,
  );
  assert.match(
    markdown,
    /\| JS \| 120 kB \| 100 kB \| \+20 % \| \*\*worse\*\* \|/u,
  );
  assert.match(
    markdown,
    /#### Desktop times\n\n\| Measure \| This change \| `main` \| Change \| \|\n/u,
  );
  assert.match(markdown, /\| Open \| 150 ms \| 140 ms \| \+7\.1 % \| {2}\|/u);
  assert.match(markdown, /\| `pnpm perf`, macOS \| measured \|/u);
  assert.match(markdown, /\| Server boot \| not run \|/u);
});

test("says so when the sizes were asked for but none was read", () => {
  const markdown = reportMarkdown({
    comparisons: [],
    outcomes: [],
    sha: "abc123",
    runUrl: "https://example.test/run",
    sizesMissing: true,
  });

  assert.match(markdown, /\*\*The sizes were not measured\*\*, see the run\./u);
});

test("formats each unit for a reader", () => {
  assert.equal(formatValue(123_456, "bytes"), "123.46 kB");
  assert.equal(formatValue(4.26, "ms"), "4.3 ms");
  assert.equal(formatValue(42.6, "ms"), "43 ms");
  assert.equal(formatValue(0.84, "% of a core"), "0.8 % of a core");
});
