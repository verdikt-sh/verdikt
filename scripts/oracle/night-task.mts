import {
  mkdirSync,
  readdirSync,
  readFileSync,
  renameSync,
  writeFileSync,
} from "node:fs";
import { dirname, join } from "node:path";

import { type JsonObject, parseJsonObject } from "../lib/json.mts";

interface Place {
  dir: string;
  seconds: number;
}

export interface Launch {
  file: string;
  args: readonly string[];
  cwd: string;
  env: Readonly<Record<string, string>>;
}

export type Ending =
  | "exited"
  | "out of heap"
  | "hung"
  | "cut"
  | "stopped for memory"
  | "night over";

export interface FinishedRun extends Place {
  ending: Ending;
  code: number | null;
  milliseconds: number;
  peakBytes: number;
}

export interface Settled {
  followUps: readonly Task[];
  keepsFolder: boolean;
}

export interface Task {
  kind: string;
  name: string;
  seconds: number;
  slack: number;
  overtime: "hung" | "cut";
  launch: (place: Place) => Launch;
  progress: (dir: string) => number;
  finished: (run: FinishedRun) => Settled;
}

export interface NotRun {
  kind: string;
  name: string;
  why: string;
}

export interface Lane {
  name: string;
  share: number;
  next: (left: { seconds: number }) => Task | null;
  left: () => readonly NotRun[];
}

export const LOG_FILE = "output.log";

export function writeJson(path: string, value: unknown): void {
  writeText(path, `${JSON.stringify(value, null, 2)}\n`);
}

export function writeText(path: string, text: string): void {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(`${path}.part`, text);
  renameSync(`${path}.part`, path);
}

export function readJson(path: string): JsonObject | null {
  try {
    return parseJsonObject(readFileSync(path, "utf8"), path);
  } catch {
    return null;
  }
}

export function readJsonFolder(dir: string): JsonObject[] {
  try {
    return readdirSync(dir)
      .filter((name) => name.endsWith(".json"))
      .toSorted((left, right) => left.localeCompare(right))
      .map((name) => readJson(join(dir, name)))
      .filter((report) => report !== null);
  } catch {
    return [];
  }
}
