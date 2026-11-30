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
  lastRecorded,
  noiseOf,
  recordedFigures,
  sizeFigures,
} from "./benchmark.mts";

export interface Outcome {
  label: string;
  result: string;
}

export interface ReportInput {
  comparisons: readonly Comparison[];
  outcomes: readonly Outcome[];
  sha: string;
  runUrl: string;
}

const MARKER = "<!-- verdikt-perf -->";
const BENCHMARK = "Verdikt";

function round(value: number, digits: number): string {
  return value.toLocaleString("en-US", {
    maximumFractionDigits: digits,
    minimumFractionDigits: 0,
  });
}

export function formatValue(value: number, unit: string): string {
  if (unit === "bytes") return `${round(value / 1000, 2)} kB`;
  if (unit === "ms") return `${round(value, value < 10 ? 1 : 0)} ms`;
  return `${round(value, 1)} ${unit}`;
}

function formatChange(change: number | null): string {
  if (change === null) return "–";
  const percent = change * 100;
  const sign = percent > 0 ? "+" : "";
  return `${sign}${round(percent, 1)} %`;
}

function status({ worse, overBudget }: Comparison): string {
  const marks = [];
  if (overBudget) marks.push("**over budget**");
  if (worse) marks.push("**worse**");
  return marks.join(", ");
}

function row(comparison: Comparison): string {
  const { figure, main, change } = comparison;
  const cells = [
    figure.name,
    formatValue(figure.value, figure.unit),
    main === null ? "–" : formatValue(main, figure.unit),
    formatChange(change),
    figure.budget === null ? "–" : formatValue(figure.budget, figure.unit),
    status(comparison),
  ];
  return `| ${cells.map((cell) => cell.replaceAll("|", "\\|")).join(" | ")} |`;
}

function verdict(result: string): string {
  if (result === "success") return "within budget";
  if (result === "failure") return "over budget or failed, see the run";
  return "not run";
}

export function reportMarkdown({
  comparisons,
  outcomes,
  sha,
  runUrl,
}: ReportInput): string {
  const lines = [
    MARKER,
    "### Performance and size",
    "",
    `Measured on ${sha}, never blocking. [The run](${runUrl}).`,
    "",
  ];
  const worse = comparisons.filter((comparison) => comparison.worse);
  if (worse.length > 0) {
    lines.push(
      `**Worse than \`main\` beyond noise:** ${worse
        .map(({ figure, change }) => `${figure.name} (${formatChange(change)})`)
        .join(", ")}.`,
      "",
    );
  }
  const groups = [...new Set(comparisons.map(({ figure }) => figure.group))];
  for (const group of groups) {
    lines.push(
      `#### ${group}`,
      "",
      "| Measure | This change | `main` | Change | Budget | |",
      "| --- | ---: | ---: | ---: | ---: | --- |",
      ...comparisons
        .filter(({ figure }) => figure.group === group)
        .map((comparison) => row(comparison)),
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
    "| Jobs | Verdict |",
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
  const figures = [
    ...(values.sizes === undefined ? [] : sizesIn(values.sizes)),
    ...values.figures.flatMap((pair) => {
      const [group, folder] = pairOf(pair);
      return figuresIn(folder, group);
    }),
  ];
  const benchmark = benchmarkOf(figures);
  const baseline =
    values.baseline === undefined
      ? []
      : lastRecorded(readIfPresent(values.baseline), BENCHMARK);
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
      comparisons: compare(benchmark, baseline),
      outcomes,
      sha: values.sha,
      runUrl: values["run-url"],
    }),
  );
}

if (process.argv[1] === import.meta.filename) {
  run();
}
