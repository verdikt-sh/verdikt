import { isJsonObject, type JsonObject } from "../lib/json.mts";

export interface BenchmarkEntry {
  name: string;
  unit: string;
  value: number;
  extra: string;
}

export interface Figure {
  name: string;
  unit: string;
  value: number;
  budget: number | null;
  group: string;
}

export interface Comparison {
  figure: Figure;
  main: number | null;
  change: number | null;
  worse: boolean;
  overBudget: boolean;
}

const SIZES_GROUP = "Sizes";
const BYTES = "bytes";
const SIZE_NOISE = 0.01;
const RUNNER_NOISE = 0.2;
const BENCHMARK_DATA = /^\s*window\.BENCHMARK_DATA\s*=\s*/u;

function finiteNumber(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

export function noiseOf(unit: string): number {
  return unit === BYTES ? SIZE_NOISE : RUNNER_NOISE;
}

export function sizeFigures(sizeLimitOutput: unknown): Figure[] {
  if (!Array.isArray(sizeLimitOutput)) return [];
  return sizeLimitOutput.flatMap((check: unknown) => {
    if (!isJsonObject(check) || typeof check.name !== "string") return [];
    const value = finiteNumber(check.size);
    if (value === null) return [];
    return [
      {
        name: `${check.name} (gzip)`,
        unit: BYTES,
        value,
        budget: finiteNumber(check.sizeLimit),
        group: SIZES_GROUP,
      },
    ];
  });
}

function figureOfLine(line: string, group: string): Figure | null {
  let parsed: unknown;
  try {
    parsed = JSON.parse(line);
  } catch {
    return null;
  }
  if (!isJsonObject(parsed) || typeof parsed.name !== "string") return null;
  const value = finiteNumber(parsed.value);
  if (value === null) return null;
  return {
    name: parsed.name,
    unit: typeof parsed.unit === "string" ? parsed.unit : "ms",
    value,
    budget: finiteNumber(parsed.budget),
    group,
  };
}

export function recordedFigures(jsonLines: string, group: string): Figure[] {
  return jsonLines
    .split("\n")
    .filter((line) => line.trim() !== "")
    .flatMap((line) => figureOfLine(line, group) ?? []);
}

const GROUP_ORDER = [SIZES_GROUP, "Desktop times", "Server"];

function groupRank(group: string): number {
  const rank = GROUP_ORDER.indexOf(group);
  return rank === -1 ? GROUP_ORDER.length : rank;
}

export function benchmarkOf(figures: readonly Figure[]): BenchmarkEntry[] {
  const worst = new Map<string, Figure>();
  for (const figure of figures) {
    const seen = worst.get(figure.name);
    if (seen === undefined || figure.value > seen.value) {
      worst.set(figure.name, figure);
    }
  }
  return [...worst.values()]
    .toSorted(
      (first, second) =>
        groupRank(first.group) - groupRank(second.group) ||
        first.group.localeCompare(second.group) ||
        first.name.localeCompare(second.name),
    )
    .map(({ name, unit, value, budget, group }) => ({
      name,
      unit,
      value,
      extra: JSON.stringify({ group, budget }),
    }));
}

function extraOf(entry: JsonObject): JsonObject {
  if (typeof entry.extra !== "string") return {};
  try {
    const parsed: unknown = JSON.parse(entry.extra);
    return isJsonObject(parsed) ? parsed : {};
  } catch {
    return {};
  }
}

export function figureOfEntry(entry: unknown): Figure | null {
  if (!isJsonObject(entry) || typeof entry.name !== "string") return null;
  const value = finiteNumber(entry.value);
  if (value === null) return null;
  const unit = typeof entry.unit === "string" ? entry.unit : "";
  const extra = extraOf(entry);
  return {
    name: entry.name,
    unit,
    value,
    budget: finiteNumber(extra.budget),
    group:
      typeof extra.group === "string"
        ? extra.group
        : unit === BYTES
          ? SIZES_GROUP
          : "Other",
  };
}

export function lastRecorded(dataJs: string, benchmark: string): Figure[] {
  let data: unknown;
  try {
    data = JSON.parse(dataJs.replace(BENCHMARK_DATA, "").replace(/;\s*$/u, ""));
  } catch {
    return [];
  }
  if (!isJsonObject(data) || !isJsonObject(data.entries)) return [];
  const runs = data.entries[benchmark];
  if (!Array.isArray(runs)) return [];
  const last: unknown = runs.at(-1);
  if (!isJsonObject(last) || !Array.isArray(last.benches)) return [];
  return last.benches.flatMap((entry: unknown) => figureOfEntry(entry) ?? []);
}

export function compare(
  current: readonly BenchmarkEntry[],
  baseline: readonly Figure[],
): Comparison[] {
  const mainValues = new Map(baseline.map(({ name, value }) => [name, value]));
  return current.flatMap((entry) => {
    const figure = figureOfEntry(entry);
    if (figure === null) return [];
    const main = mainValues.get(figure.name) ?? null;
    const change =
      main === null || main === 0 ? null : (figure.value - main) / main;
    return [
      {
        figure,
        main,
        change,
        worse: change !== null && change > noiseOf(figure.unit),
        overBudget: figure.budget !== null && figure.value > figure.budget,
      },
    ];
  });
}
