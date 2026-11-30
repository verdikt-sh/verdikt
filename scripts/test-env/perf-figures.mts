import { appendFileSync, mkdirSync } from "node:fs";
import { join, resolve } from "node:path";

type Environment = Readonly<Record<string, string | undefined>>;

export interface PerfFigureInput {
  name: string;
  value: number;
  unit?: string;
}

const FIGURES_VARIABLE = "VERDIKT_PERF_FIGURES";
const REPO_ROOT = resolve(import.meta.dirname, "../..");

export function perfFiguresFolder(env: Environment): string | null {
  const folder = env[FIGURES_VARIABLE];
  return folder === undefined || folder === ""
    ? null
    : resolve(REPO_ROOT, folder);
}

export function recordPerfFigure(
  { name, value, unit = "ms" }: PerfFigureInput,
  env: Environment = process.env,
): void {
  const folder = perfFiguresFolder(env);
  if (folder === null || !Number.isFinite(value) || value < 0) return;
  mkdirSync(folder, { recursive: true });
  appendFileSync(
    join(folder, `${String(process.pid)}.jsonl`),
    `${JSON.stringify({ name, unit, value })}\n`,
  );
}
