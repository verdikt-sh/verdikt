import { formatStoredBytes } from "~/lib/format";

export type PolicyChoice = { limit: number | null; label: string };

const GIGABYTE = 1_000_000_000;

const FOREVER: PolicyChoice = { limit: null, label: "Forever" };

const NO_LIMIT: PolicyChoice = { limit: null, label: "No limit" };

const AGES = [30, 90, 365];

const SIZES = [10, 20, 40, 80].map((size) => size * GIGABYTE);

function withCurrent(
  offered: readonly number[],
  current: number | null,
): number[] {
  return current === null || offered.includes(current)
    ? [...offered]
    : [...offered, current].toSorted((one, other) => one - other);
}

export function ageLabel(days: number): string {
  if (days === 365) {
    return "1 year";
  }
  return days === 1 ? "1 day" : `${String(days)} days`;
}

export function ageChoices(current: number | null): PolicyChoice[] {
  return [
    FOREVER,
    ...withCurrent(AGES, current).map((days) => ({
      limit: days,
      label: ageLabel(days),
    })),
  ];
}

export function sizeChoices(current: number | null): PolicyChoice[] {
  return [
    NO_LIMIT,
    ...withCurrent(SIZES, current).map((bytes) => ({
      limit: bytes,
      label: formatStoredBytes(bytes),
    })),
  ];
}
