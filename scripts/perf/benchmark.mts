import {
  isJsonObject,
  type JsonObject,
  objectField,
  objectsField,
  stringField,
} from "../lib/json.mts";

export const BENCHMARK = "Verdikt";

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
  group: string;
}

export interface Comparison {
  figure: Figure;
  main: number | null;
  recent: readonly number[];
  change: number | null;
  worse: boolean;
}

export interface MissingFigure {
  name: string;
  seen: number;
  runs: number;
}

const SIZES_GROUP = "Sizes";
export const DESKTOP_GROUP = "Desktop times";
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
    group,
  };
}

export function recordedFigures(jsonLines: string, group: string): Figure[] {
  return jsonLines
    .split("\n")
    .filter((line) => line.trim() !== "")
    .flatMap((line) => figureOfLine(line, group) ?? []);
}

const GROUP_ORDER = [SIZES_GROUP, DESKTOP_GROUP, "Server"];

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
    .map(({ name, unit, value, group }) => ({
      name,
      unit,
      value,
      extra: JSON.stringify({ group }),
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
    group:
      typeof extra.group === "string"
        ? extra.group
        : unit === BYTES
          ? SIZES_GROUP
          : "Other",
  };
}

export const RECENT_RUNS = 5;

const MISSING_RUNS = 20;

function recordedRuns(dataJs: string, benchmark: string): JsonObject[] {
  let data: unknown;
  try {
    data = JSON.parse(dataJs.replace(BENCHMARK_DATA, "").replace(/;\s*$/u, ""));
  } catch {
    return [];
  }
  if (!isJsonObject(data) || !isJsonObject(data.entries)) return [];
  const runs = data.entries[benchmark];
  return Array.isArray(runs) ? runs.filter(isJsonObject) : [];
}

export function commitsWithFiguresOf(
  group: string,
  { dataJs, benchmark }: { dataJs: string; benchmark: string },
): string[] {
  return recordedRuns(dataJs, benchmark)
    .filter((run) =>
      objectsField(run, "benches").some(
        (entry) => figureOfEntry(entry)?.group === group,
      ),
    )
    .flatMap((run) => stringField(objectField(run, "commit"), "id") ?? []);
}

function runsIn(
  dataJs: string,
  { benchmark, count }: { benchmark: string; count: number },
): Figure[][] {
  return recordedRuns(dataJs, benchmark)
    .slice(-count)
    .map(({ benches }) =>
      Array.isArray(benches)
        ? benches.flatMap((entry: unknown) => figureOfEntry(entry) ?? [])
        : [],
    );
}

export function recentRecorded(
  dataJs: string,
  benchmark: string,
  count = RECENT_RUNS,
): Map<string, number[]> {
  const recent = new Map<string, number[]>();
  for (const { name, value } of runsIn(dataJs, { benchmark, count }).flat()) {
    recent.set(name, [...(recent.get(name) ?? []), value]);
  }
  return recent;
}

export function noLongerMeasured(
  current: readonly BenchmarkEntry[],
  { dataJs, benchmark }: { dataJs: string; benchmark: string },
): MissingFigure[] {
  const runs = runsIn(dataJs, { benchmark, count: MISSING_RUNS });
  const measured = new Set(current.map(({ name }) => name));
  const seen = new Map<string, number>();
  for (const run of runs) {
    for (const name of new Set(run.map((figure) => figure.name))) {
      if (!measured.has(name)) {
        seen.set(name, (seen.get(name) ?? 0) + 1);
      }
    }
  }
  return [...seen].map(([name, count]) => ({
    name,
    seen: count,
    runs: runs.length,
  }));
}

export function median(values: readonly number[]): number {
  const sorted = values.toSorted((first, second) => first - second);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1
    ? (sorted[middle] ?? 0)
    : ((sorted[middle - 1] ?? 0) + (sorted[middle] ?? 0)) / 2;
}

function referenceOf(unit: string, recent: readonly number[]): number | null {
  if (recent.length === 0) return null;
  return unit === BYTES ? (recent.at(-1) ?? null) : median(recent);
}

export function compare(
  current: readonly BenchmarkEntry[],
  history: ReadonlyMap<string, readonly number[]>,
): Comparison[] {
  return current.flatMap((entry) => {
    const figure = figureOfEntry(entry);
    if (figure === null) return [];
    const recent = history.get(figure.name) ?? [];
    const main = referenceOf(figure.unit, recent);
    const change =
      main === null || main === 0 ? null : (figure.value - main) / main;
    return [
      {
        figure,
        main,
        recent,
        change,
        worse:
          change === null
            ? main === 0 && figure.value > 0
            : change > noiseOf(figure.unit),
      },
    ];
  });
}
