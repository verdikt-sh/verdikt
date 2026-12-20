import type { AbAgainView, CheckedVariant, RunAgainView } from "@repo/sdk";

import { STEP } from "~/lib/flow-node";
import { formatCount, formatCounted } from "~/lib/format";
import { messageOf } from "~/lib/messages";

const VARIANT = { one: "variant", other: "variants" };

type AbVariant = AbAgainView["variants"][number];

type AgainReason = RunAgainView["rows"][number]["reason"];

export type VariantRow = {
  value: AbVariant["value"];
  label: string;
  ran: boolean;
  checked: boolean;
};

export function runNumberLabel(number: number): string {
  return `run ${formatCount(number)}`;
}

export function launchRefusalOf(view: RunAgainView): string | null {
  if (view.refused !== null) return view.refused;
  return view.flowGone
    ? messageOf("FLOW.RUN_AGAIN_FLOW_GONE", { flow: view.flowName }).text
    : null;
}

export function againNoteOf(reason: AgainReason, earlier: number): string {
  switch (reason) {
    case "unchanged":
      return `unchanged, keeps its ${runNumberLabel(earlier)} result`;
    case "changed":
      return "changed in this flow";
    case "new":
      return "new in this flow";
    case "unfinished":
      return `did not succeed in ${runNumberLabel(earlier)}`;
    case "conversation":
      return "goes on from a step that runs again";
    case "after":
      return "comes after a step that runs again";
  }
}

export function againSummaryOf(view: RunAgainView, earlier: number): string {
  const run = `Run ${formatCount(earlier)}`;
  const kept = view.rows.filter((row) => row.kept).length;
  const next = `Run ${formatCount(view.number)}`;
  const keeps =
    kept === 0
      ? `${next} starts from the first step`
      : `${next} keeps ${formatCounted(kept, STEP)} of ${runNumberLabel(earlier)} and runs again from the first changed step`;
  return `${keeps}, with today's flow frozen for it. ${run} stays as it was.`;
}

export function launchLabelOf(checked: number): string {
  return `Launch ${formatCounted(checked, VARIANT)}`;
}

export function variantColumnsOf(variants: readonly AbVariant[]): string[] {
  const keys = new Set<string>();
  for (const { value } of variants) {
    if (typeof value !== "string") {
      for (const key of Object.keys(value)) keys.add(key);
    }
  }
  return keys.size === 0 ? ["value"] : [...keys];
}

export function cellOf(value: AbVariant["value"], column: string): string {
  if (typeof value === "string") {
    return column === "value" ? value : "";
  }
  const cell = value[column];
  if (cell === undefined || cell === null) return "";
  return typeof cell === "string" ? cell : JSON.stringify(cell);
}

export function newVariantOf(
  columns: readonly string[],
  cells: Readonly<Record<string, string>>,
): CheckedVariant["value"] {
  if (columns.length === 1 && columns[0] === "value") {
    return cells.value ?? "";
  }
  return Object.fromEntries(columns.map((key) => [key, cells[key] ?? ""]));
}

export function variantRowsOf(ab: AbAgainView): VariantRow[] {
  return ab.variants.map(({ value, label, ran }) => ({
    value,
    label,
    ran,
    checked: !ran,
  }));
}

export function abSummaryOf({
  rows,
  earlier,
  stepId,
  sameCommit,
  sameGoal,
}: {
  rows: readonly VariantRow[];
  earlier: number;
  stepId: string;
  sameCommit: boolean;
  sameGoal: boolean;
}): string {
  const run = runNumberLabel(earlier);
  const fresh = rows.filter(({ checked }) => checked).length;
  const kept = rows.filter(({ checked, ran }) => !checked && ran).length;
  const parts = [
    `${stepId} runs over ${formatCounted(fresh + kept, VARIANT)}: ${formatCount(kept)} kept from ${run}, ${formatCount(fresh)} new.`,
  ];
  if (sameCommit && sameGoal) {
    parts.push(`Same commit and same goal as ${run}.`);
  } else if (sameGoal) {
    parts.push(
      `Another commit than ${run}: kept results were made on its code.`,
    );
  } else if (sameCommit) {
    parts.push(`Another goal than ${run}: kept results answer its goal.`);
  } else {
    parts.push(
      `Another commit and another goal than ${run}: kept results answer its goal, on its code.`,
    );
  }
  return parts.join(" ");
}

export function checkedVariantsOf(
  rows: readonly VariantRow[],
): CheckedVariant[] {
  return rows.map(({ value, checked }) => ({ value, checked }));
}
