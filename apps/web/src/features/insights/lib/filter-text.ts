import type { CostChoices, CostDimension, CostFilter } from "@repo/sdk";

import { dimensionName, labelKeyOf } from "~/features/insights/lib/dimensions";

export type Dimensions = CostChoices["dimensions"];

export type FilterValue = Dimensions[number]["values"][number];

const ID = /^[0-9a-f]{8}-[0-9a-f-]{27}$/iu;

export function valuesOf(
  dimensions: Dimensions,
  by: CostDimension,
): FilterValue[] {
  return dimensions.find((known) => known.by === by)?.values ?? [];
}

function fallbackName(by: CostDimension, key: string | null): string {
  const label = labelKeyOf(by);
  const name = label ?? dimensionName(by).toLowerCase();
  if (key === null) {
    return `${label === null ? "No" : "Without"} ${name}`;
  }
  if (key === "") {
    return name;
  }
  return ID.test(key) ? `One ${name}` : key;
}

export function filterText(
  { by, in: keys }: CostFilter,
  dimensions: Dimensions,
): string {
  const values = valuesOf(dimensions, by);
  const [first, ...others] = keys.map(
    (key) =>
      values.find((value) => value.key === key)?.name ?? fallbackName(by, key),
  );
  const [second] = others;
  if (second === undefined) {
    return first ?? "";
  }
  return others.length === 1
    ? `${first ?? ""}, ${second}`
    : `${first ?? ""} and ${String(others.length)} more`;
}
