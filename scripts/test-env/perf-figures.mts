import { appendFileSync, mkdirSync } from "node:fs";
import { join, resolve } from "node:path";

type Environment = Readonly<Record<string, string | undefined>>;

export interface PerfFigureInput {
  name: string;
  value: number;
  budget: number;
  unit?: string;
}

const FIGURES_VARIABLE = "VERDIKT_PERF_FIGURES";
const REPO_ROOT = resolve(import.meta.dirname, "../..");

export function recordPerfFigure(
  { name, value, budget, unit = "ms" }: PerfFigureInput,
  env: Environment = process.env,
): void {
  const folder = env[FIGURES_VARIABLE];
  if (
    folder === undefined ||
    folder === "" ||
    !Number.isFinite(value) ||
    value < 0
  ) {
    return;
  }
  const absolute = resolve(REPO_ROOT, folder);
  mkdirSync(absolute, { recursive: true });
  appendFileSync(
    join(absolute, `${String(process.pid)}.jsonl`),
    `${JSON.stringify({ name, unit, value, budget })}\n`,
  );
}
