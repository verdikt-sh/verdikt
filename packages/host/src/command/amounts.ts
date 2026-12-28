import { mistyped } from "@repo/host/command/command-refusal";

const STEP = 1000;
const UNITS = ["B", "kB", "MB", "GB", "TB"] as const;
const SIZE = /^(\d+(?:\.\d+)?)\s*(b|kb|mb|gb|tb)?$/iu;

export function bytesText(bytes: number): string {
  let left = bytes;
  let unit = 0;
  while (left >= STEP && unit < UNITS.length - 1) {
    left /= STEP;
    unit += 1;
  }
  const shown =
    unit === 0 || left >= 100 ? String(Math.round(left)) : left.toFixed(1);
  return `${shown} ${UNITS[unit] ?? ""}`;
}

export function bytesOf(text: string, help: string): number {
  const [, amount, unit = "b"] = SIZE.exec(text.trim()) ?? [];
  const at = UNITS.findIndex(
    (known) => known.toLowerCase() === unit.toLowerCase(),
  );
  const bytes = Math.round(Number(amount) * STEP ** at);
  if (amount === undefined || bytes < 1 || !Number.isSafeInteger(bytes)) {
    throw mistyped("--bytes takes a size, such as 500MB or 20GB.", help);
  }
  return bytes;
}

export function daysOf(text: string, help: string): number {
  if (!/^\d{1,4}$/u.test(text) || Number(text) < 1) {
    throw mistyped("--days takes a number of days, such as 90.", help);
  }
  return Number(text);
}

export function wholeNumber(given: string): number | null {
  return /^\d{1,6}$/u.test(given) ? Number(given) : null;
}
