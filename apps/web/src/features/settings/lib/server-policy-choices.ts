import type { InsightsPolicyRules } from "@repo/sdk";

import { formatDays, formatStoredBytes } from "~/lib/format";

export type ServerPolicyAge = Pick<
  InsightsPolicyRules,
  "maxAgeDays" | "afterArchiveDays"
>;

export type ServerPolicyChoice<Value> = {
  id: string;
  label: string;
  heading?: string;
  value: Value;
};

type AgeOffer = {
  kind: string;
  knowsArchive: boolean;
  current: ServerPolicyAge;
};

type WhenFull = InsightsPolicyRules["whenFull"];

const GIGABYTE = 1_000_000_000;

const YEAR = 365;

const AGES = [30, 90, YEAR];

const REPLACED_AGES = [30, 90];

const KIND_SIZES = [10, 20, 40, 80];

const TOTAL_SIZES = [20, 40, 80];

const NO_LIMIT = "none";

export const WHEN_FULL_LABELS: Record<WhenFull, string> = {
  delete: "Delete the oldest",
  stop: "Stop receiving",
};

export const WHEN_FULL_CHOICES: readonly ServerPolicyChoice<WhenFull>[] = (
  ["delete", "stop"] as const
).map((value) => ({ id: value, label: WHEN_FULL_LABELS[value], value }));

export function ageLabel({
  maxAgeDays,
  afterArchiveDays,
}: ServerPolicyAge): string {
  if (afterArchiveDays === null) {
    return maxAgeDays === null ? "Forever" : formatDays(maxAgeDays);
  }
  const archived = `${formatDays(afterArchiveDays)} after archive`;
  return maxAgeDays === null
    ? archived
    : `${formatDays(maxAgeDays)}, or ${archived}`;
}

export function ageId({
  maxAgeDays,
  afterArchiveDays,
}: ServerPolicyAge): string {
  return `${String(maxAgeDays)}/${String(afterArchiveDays)}`;
}

function ageChoice(age: ServerPolicyAge): ServerPolicyChoice<ServerPolicyAge> {
  return { id: ageId(age), label: ageLabel(age), value: age };
}

export function ageChoices({
  kind,
  knowsArchive,
  current,
}: AgeOffer): ServerPolicyChoice<ServerPolicyAge>[] {
  const isReplaced = kind === "replaced-documents";
  const plain = [null, ...(isReplaced ? REPLACED_AGES : AGES)].map((days) =>
    ageChoice({ maxAgeDays: days, afterArchiveDays: null }),
  );
  const archived =
    isReplaced || !knowsArchive
      ? []
      : AGES.map((days) => ({
          ...ageChoice({ maxAgeDays: null, afterArchiveDays: days }),
          heading: "Once the task is archived",
        }));
  const isListed = [...plain, ...archived].some(
    ({ id }) => id === ageId(current),
  );
  return [...plain, ...(isListed ? [] : [ageChoice(current)]), ...archived];
}

export function sizeLabel(bytes: number | null): string {
  return bytes === null ? "No limit" : formatStoredBytes(bytes);
}

export function sizeId(bytes: number | null): string {
  return bytes === null ? NO_LIMIT : String(bytes);
}

export function sizeChoices(
  current: number | null,
  of: "kind" | "total",
): ServerPolicyChoice<number | null>[] {
  const offered = (of === "kind" ? KIND_SIZES : TOTAL_SIZES).map(
    (size) => size * GIGABYTE,
  );
  const sizes =
    current === null || offered.includes(current)
      ? offered
      : [...offered, current].toSorted((one, other) => one - other);
  return [null, ...sizes].map((bytes) => ({
    id: sizeId(bytes),
    label: sizeLabel(bytes),
    value: bytes,
  }));
}
