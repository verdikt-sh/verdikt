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
  sizesMissing?: boolean;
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

function row({ figure, main, change, worse }: Comparison): string {
  const cells = [
    figure.name,
    formatValue(figure.value, figure.unit),
    main === null ? "–" : formatValue(main, figure.unit),
    formatChange(change),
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
  outcomes,
  sha,
  runUrl,
  sizesMissing = false,
}: ReportInput): string {
  const lines = [
    MARKER,
    "### Performance and size",
    "",
    `Measured on ${sha} and compared with the last figures of \`main\`. Nothing here blocks. [The run](${runUrl}).`,
    "",
  ];
  if (sizesMissing) {
    lines.push("**The sizes were not measured**, see the run.", "");
  }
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
    const rows = comparisons.filter(({ figure }) => figure.group === group);
    lines.push(
      `#### ${group}`,
      "",
      "| Measure | This change | `main` | Change | |",
      "| --- | ---: | ---: | ---: | --- |",
      ...rows.map(row),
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
      sizesMissing: values.sizes !== undefined && sizes.length === 0,
    }),
  );
}

if (process.argv[1] === import.meta.filename) {
  run();
}
