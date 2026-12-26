import assert from "node:assert/strict";
import { test } from "node:test";

import {
  benchmarkOf,
  compare,
  figureOfEntry,
  median,
  noLongerMeasured,
  recentRecorded,
  recordedFigures,
  sizeFigures,
} from "./benchmark.mts";
import { formatRecent, formatValue, reportMarkdown } from "./report.mts";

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

test("keeps each figure's values over the last five runs of the history file, oldest first", () => {
  const dataJs = `window.BENCHMARK_DATA = ${JSON.stringify({
    entries: {
      Verdikt: [1, 2, 3, 4, 5, 6].map((value) => ({
        benches: [
          { name: "A", unit: "ms", value },
          ...(value === 6 ? [{ name: "New", unit: "ms", value: 9 }] : []),
        ],
      })),
    },
  })}`;

  assert.deepEqual(
    [...recentRecorded(dataJs, "Verdikt")],
    [
      ["A", [2, 3, 4, 5, 6]],
      ["New", [9]],
    ],
  );
  assert.deepEqual([...recentRecorded("not a history", "Verdikt")], []);
});

function historyOf(runs: readonly (readonly string[])[]): string {
  return `window.BENCHMARK_DATA = ${JSON.stringify({
    entries: {
      Verdikt: runs.map((names) => ({
        benches: names.map((name) => ({ name, unit: "ms", value: 1 })),
      })),
    },
  })}`;
}

test("names the figures of the last twenty runs that today's run does not have, and in how many runs they were", () => {
  const history = historyOf([
    ["Open", "Long gone"],
    ...Array.from({ length: 13 }, () => ["Open", "5,000 tasks"]),
    ...Array.from({ length: 7 }, () => ["Open"]),
  ]);
  const current = benchmarkOf([
    { name: "Open", unit: "ms", value: 1, group: "Desktop times" },
  ]);

  const missing = noLongerMeasured(current, {
    dataJs: history,
    benchmark: "Verdikt",
  });

  assert.deepEqual(missing, [{ name: "5,000 tasks", seen: 13, runs: 20 }]);
  assert.match(
    reportMarkdown({
      comparisons: [],
      missing,
      outcomes: [],
      sha: "abc123",
      runUrl: "https://example.test/run",
    }),
    /The run\]\(https:\/\/example\.test\/run\)\.\n\n\*\*No longer measured:\*\* 5,000 tasks \(in 13 of the last 20 runs\)\.\n/u,
  );
});

test("says nothing of missing figures when today's run has them all, or no history can be read", () => {
  const current = benchmarkOf([
    { name: "Open", unit: "ms", value: 1, group: "Desktop times" },
  ]);

  const missing = noLongerMeasured(current, {
    dataJs: historyOf([["Open"], ["Open"]]),
    benchmark: "Verdikt",
  });

  assert.deepEqual(missing, []);
  assert.deepEqual(
    noLongerMeasured(current, { dataJs: "", benchmark: "Verdikt" }),
    [],
  );
  assert.doesNotMatch(
    reportMarkdown({
      comparisons: [],
      missing,
      outcomes: [],
      sha: "abc123",
      runUrl: "https://example.test/run",
    }),
    /No longer measured/u,
  );
});

test("takes the middle value as the median, or the mean of the two middle ones", () => {
  assert.equal(median([472, 344, 348]), 348);
  assert.equal(median([4, 1, 3, 2]), 2.5);
});

test("compares a time with the median of main's recent runs and a size with its last run", () => {
  const comparisons = compare(
    benchmarkOf([
      { name: "Paint", unit: "ms", value: 668, group: "Web" },
      { name: "JS", unit: "bytes", value: 100, group: "Sizes" },
    ]),
    new Map([
      ["Paint", [344, 472, 348, 360, 600]],
      ["JS", [90, 95, 100]],
    ]),
  );

  assert.deepEqual(
    comparisons.map(({ figure, main, recent, worse }) => [
      figure.name,
      main,
      recent,
      worse,
    ]),
    [
      ["JS", 100, [90, 95, 100], false],
      ["Paint", 360, [344, 472, 348, 360, 600], true],
    ],
  );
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
    new Map([
      ["JS", [100]],
      ["CSS", [100]],
      ["Open", [100]],
      ["Echo", [100]],
    ]),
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

test("writes the report of a run on main with one table per group, no budget column, the worse figures named above, and the jobs' results", () => {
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
    new Map([
      ["JS", [100_000]],
      ["Open", [140]],
    ]),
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

  assert.ok(markdown.startsWith("### Performance and size\n"));
  assert.doesNotMatch(markdown, /<!--/u);
  assert.match(
    markdown,
    /Measured on `main` at abc123, after the merge, and compared with the runs of `main` before it: a size with its last run, any other figure with the median of its last 5 runs\. Nothing here blocks\./u,
  );
  assert.doesNotMatch(markdown, /budget/iu);
  assert.doesNotMatch(markdown, /not measured/u);
  assert.match(
    markdown,
    /\*\*Worse than before beyond noise:\*\* JS \(\+20 %\)\./u,
  );
  assert.match(markdown, /#### Sizes[\s\S]*#### Desktop times/u);
  assert.match(
    markdown,
    /#### Sizes\n\n\| Measure \| This run \| Before \| Change \| \|\n/u,
  );
  assert.match(
    markdown,
    /\| JS \| 120 kB \| 100 kB \| \+20 % \| \*\*worse\*\* \|/u,
  );
  assert.match(
    markdown,
    /#### Desktop times\n\n\| Measure \| This run \| Before \| Change \| Last 5 runs before \| \|\n/u,
  );
  assert.match(
    markdown,
    /\| Open \| 150 ms \| 140 ms \| \+7\.1 % \| 140 ms \| {2}\|/u,
  );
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
  assert.equal(formatValue(0, "long tasks"), "0 long tasks");
  assert.equal(formatValue(3, "long tasks"), "3 long tasks");
  assert.equal(formatRecent([344, 472.4, 348], "ms"), "344 · 472 · 348 ms");
  assert.equal(formatRecent([], "ms"), "–");
});

test("marks a count that rose from zero on main as worse, and keeps zero to zero unchanged", () => {
  const comparisons = compare(
    benchmarkOf([
      { name: "Long tasks", unit: "long tasks", value: 2, group: "Desktop" },
      { name: "Idle tasks", unit: "long tasks", value: 0, group: "Desktop" },
    ]),
    new Map([
      ["Long tasks", [0]],
      ["Idle tasks", [0]],
    ]),
  );

  assert.deepEqual(
    comparisons.map(({ figure, main, change, worse }) => [
      figure.name,
      main,
      change,
      worse,
    ]),
    [
      ["Idle tasks", 0, null, false],
      ["Long tasks", 0, null, true],
    ],
  );

  const markdown = reportMarkdown({
    comparisons,
    outcomes: [],
    sha: "abc123",
    runUrl: "https://example.test/run",
  });

  assert.match(
    markdown,
    /\*\*Worse than before beyond noise:\*\* Long tasks \(from 0\)\./u,
  );
  assert.match(
    markdown,
    /\| Long tasks \| 2 long tasks \| 0 long tasks \| from 0 \| 0 long tasks \| \*\*worse\*\* \|/u,
  );
  assert.match(
    markdown,
    /\| Idle tasks \| 0 long tasks \| 0 long tasks \| – \| 0 long tasks \| {2}\|/u,
  );
});
