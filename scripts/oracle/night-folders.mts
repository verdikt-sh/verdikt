import { lstatSync, readdirSync, rmSync } from "node:fs";
import { join } from "node:path";

import { stringField } from "../lib/json.mts";
import { readJson } from "./night-task.mts";

const NIGHTS_KEPT = 14;
const DAY_MS = 24 * 3600 * 1000;
const STAMP = /^(\d{4}-\d{2}-\d{2})T(\d{2})-(\d{2})-(\d{2})$/u;

function two(value: number): string {
  return String(value).padStart(2, "0");
}

export function stampOf(date: Date): string {
  const day = [date.getFullYear(), date.getMonth() + 1, date.getDate()];
  const time = [date.getHours(), date.getMinutes(), date.getSeconds()];
  return `${day.map(two).join("-")}T${time.map(two).join("-")}`;
}

function startOf(name: string): number | null {
  const [, day, hours, minutes, seconds] = STAMP.exec(name) ?? [];
  if (day === undefined) return null;
  const at = Date.parse(
    `${day}T${hours ?? ""}:${minutes ?? ""}:${seconds ?? ""}`,
  );
  return Number.isNaN(at) ? null : at;
}

function isOwnNight(folder: string, name: string): boolean {
  if (!lstatSync(folder).isDirectory()) return false;
  const report = readJson(join(folder, "report.json"));
  return report !== null && stringField(report, "night") === name;
}

export function removeOldNights(out: string, now: Date): string[] {
  const oldest = now.getTime() - NIGHTS_KEPT * DAY_MS;
  return readdirSync(out).filter((name) => {
    const at = startOf(name);
    const folder = join(out, name);
    if (at === null || at >= oldest || !isOwnNight(folder, name)) return false;
    rmSync(folder, { recursive: true });
    return true;
  });
}
