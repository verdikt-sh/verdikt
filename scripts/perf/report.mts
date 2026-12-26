import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";
import { parseArgs } from "node:util";

import {
  benchmarkOf,
  compare,
  type Comparison,
  type Figure,
  type MissingFigure,
  noiseOf,
  noLongerMeasured,
  RECENT_RUNS,
  recentRecorded,
  recordedFigures,
  sizeFigures,
} from "./benchmark.mts";

export interface Outcome {
  label: string;
  result: string;
}

export interface ReportInput {
  comparisons: readonly Comparison[];
  missing?: readonly MissingFigure[];
  outcomes: readonly Outcome[];
  sha: string;
  runUrl: string;
  sizesMissing?: boolean;
}

const BENCHMARK = "Verdikt";

function round(value: number, digits: number): string {
  return value.toLocaleString("en-US", {
    maximumFractionDigits: digits,
    minimumFractionDigits: 0,
  });
}

function amountOf(value: number, unit: string): [string, string] {
  if (unit === "bytes") return [round(value / 1000, 2), "kB"];
  if (unit === "ms") return [round(value, value < 10 ? 1 : 0), "ms"];
  return [round(value, 1), unit];
}

export function formatValue(value: number, unit: string): string {
  return amountOf(value, unit).join(" ");
}

export function formatRecent(values: readonly number[], unit: string): string {
  if (values.length === 0) return "–";
  const amounts = values.map((value) => amountOf(value, unit)[0]);
  return `${amounts.join(" · ")} ${amountOf(0, unit)[1]}`;
}

function showsRecent(comparisons: readonly Comparison[]): boolean {
  return comparisons.some(({ figure }) => figure.unit !== "bytes");
}

function formatChange({ figure, main, change }: Comparison): string {
  if (main === 0 && figure.value > 0) return "from 0";
  if (change === null) return "–";
  const percent = change * 100;
  const sign = percent > 0 ? "+" : "";
  return `${sign}${round(percent, 1)} %`;
}

function row(comparison: Comparison, withRecent: boolean): string {
  const { figure, main, recent, worse } = comparison;
  const cells = [
    figure.name,
    formatValue(figure.value, figure.unit),
    main === null ? "–" : formatValue(main, figure.unit),
    formatChange(comparison),
    ...(withRecent ? [formatRecent(recent, figure.unit)] : []),
    worse ? "**worse**" : "",
  ];
  return `| ${cells.map((cell) => cell.replaceAll("|", "\\|")).join(" | ")} |`;
}

function verdict(result: string): string {
  if (result === "success") return "measured";
  if (result === "failure") return "failed, see the run";
  return "not run";
}

export function reportMarkdown({
  comparisons,
  missing = [],
  outcomes,
  sha,
  runUrl,
  sizesMissing = false,
}: ReportInput): string {
  const lines = [
    "### Performance and size",
    "",
    `Measured on \`main\` at ${sha}, after the merge, and compared with the runs of \`main\` before it: a size with its last run, any other figure with the median of its last ${RECENT_RUNS} runs. Nothing here blocks. [The run](${runUrl}).`,
    "",
  ];
  if (sizesMissing) {
    lines.push("**The sizes were not measured**, see the run.", "");
  }
  if (missing.length > 0) {
    lines.push(
      `**No longer measured:** ${missing
        .map(
          ({ name, seen, runs }) =>
            `${name} (in ${String(seen)} of the last ${String(runs)} runs)`,
        )
        .join(", ")}.`,
      "",
    );
  }
  const worse = comparisons.filter((comparison) => comparison.worse);
  if (worse.length > 0) {
    lines.push(
      `**Worse than before beyond noise:** ${worse
        .map(
          (comparison) =>
            `${comparison.figure.name} (${formatChange(comparison)})`,
        )
        .join(", ")}.`,
      "",
    );
  }
  const groups = [...new Set(comparisons.map(({ figure }) => figure.group))];
  for (const group of groups) {
    const rows = comparisons.filter(({ figure }) => figure.group === group);
    const withRecent = showsRecent(rows);
    lines.push(
      `#### ${group}`,
      "",
      withRecent
        ? `| Measure | This run | Before | Change | Last ${RECENT_RUNS} runs before | |`
        : "| Measure | This run | Before | Change | |",
      withRecent
        ? "| --- | ---: | ---: | ---: | ---: | --- |"
        : "| --- | ---: | ---: | ---: | --- |",
      ...rows.map((comparison) => row(comparison, withRecent)),
      "",
    );
  }
  if (comparisons.length > 0) {
    lines.push(
      `Noise: a size counts as worse past ${round(noiseOf("bytes") * 100, 0)} % of growth, a time or other runner figure past ${round(noiseOf("ms") * 100, 0)} %.`,
      "",
    );
  }
  lines.push(
    "| Jobs | Result |",
    "| --- | --- |",
    ...outcomes.map(({ label, result }) => `| ${label} | ${verdict(result)} |`),
  );
  return `${lines.join("\n")}\n`;
}

function readIfPresent(path: string): string {
  return existsSync(path) ? readFileSync(path, "utf8") : "";
}

function figuresIn(folder: string, group: string): Figure[] {
  if (!existsSync(folder)) return [];
  return readdirSync(folder)
    .filter((file) => file.endsWith(".jsonl"))
    .toSorted()
    .flatMap((file) =>
      recordedFigures(readFileSync(join(folder, file), "utf8"), group),
    );
}

function sizesIn(path: string): Figure[] {
  const text = readIfPresent(path);
  if (text === "") return [];
  try {
    return sizeFigures(JSON.parse(text));
  } catch {
    return [];
  }
}

function pairOf(value: string): [string, string] {
  const at = value.indexOf("=");
  if (at <= 0) throw new Error(`expected label=value, got "${value}"`);
  return [value.slice(0, at), value.slice(at + 1)];
}

function run(): void {
  const { values } = parseArgs({
    options: {
      sizes: { type: "string" },
      figures: { type: "string", multiple: true, default: [] },
      baseline: { type: "string" },
      outcome: { type: "string", multiple: true, default: [] },
      sha: { type: "string", default: "" },
      "run-url": { type: "string", default: "" },
      out: { type: "string", default: "report" },
    },
  });
  const sizes = values.sizes === undefined ? [] : sizesIn(values.sizes);
  const figures = [
    ...sizes,
    ...values.figures.flatMap((pair) => {
      const [group, folder] = pairOf(pair);
      return figuresIn(folder, group);
    }),
  ];
  const benchmark = benchmarkOf(figures);
  const dataJs =
    values.baseline === undefined ? "" : readIfPresent(values.baseline);
  const outcomes = values.outcome.map((pair) => {
    const [label, result] = pairOf(pair);
    return { label, result };
  });
  mkdirSync(values.out, { recursive: true });
  writeFileSync(
    join(values.out, "benchmark.json"),
    `${JSON.stringify(benchmark, null, 2)}\n`,
  );
  writeFileSync(
    join(values.out, "report.md"),
    reportMarkdown({
      comparisons: compare(benchmark, recentRecorded(dataJs, BENCHMARK)),
      missing: noLongerMeasured(benchmark, { dataJs, benchmark: BENCHMARK }),
      outcomes,
      sha: values.sha,
      runUrl: values["run-url"],
      sizesMissing: values.sizes !== undefined && sizes.length === 0,
    }),
  );
}

if (process.argv[1] === import.meta.filename) {
  run();
}
