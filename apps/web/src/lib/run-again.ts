import type {
  AbAgain,
  AbAgainView,
  Budget,
  CheckedVariant,
  FlowInput,
  RunAgainView,
} from "@repo/sdk";

import type { LabelChange } from "~/lib/flow-in-task";
import { formatCompactCount, formatCount, formatCounted } from "~/lib/format";
import { messageOf } from "~/lib/messages";

const VARIANT = { one: "variant", other: "variants" };

export const MODIFIED_AGAIN_LABEL = "Run again with the modified flow…";

const BUDGET_FIELD = "budget";

type AbVariant = AbAgainView["variants"][number];

type ListedItem = NonNullable<FlowInput["items"]>[number];

type AgainReason = RunAgainView["rows"][number]["reason"];

export type VariantRow = {
  value: AbVariant["value"];
  label: string;
  ran: boolean;
  checked: boolean;
  budget: Budget | null;
};

export type VariantCells = Readonly<Record<string, string>>;

export type BudgetSummary = {
  each: string | null;
  cells: string[] | null;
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

export function againLabelsOf({ otherLabels }: RunAgainView): {
  changes: LabelChange[];
  ownTask: boolean;
} {
  const kept = otherLabels.filter(({ needsOwnTask }) => needsOwnTask);
  const ownTask = kept.length > 0;
  return {
    changes: (ownTask ? kept : otherLabels).map(({ key, own, task }) => ({
      from: { key, value: task },
      to: { key, value: own },
    })),
    ownTask,
  };
}

export function keepsSteps(
  { rows, ab: shown }: RunAgainView,
  ab: AbAgain | null,
): boolean {
  if (ab === null) return rows.some(({ kept }) => kept);
  return (
    rows[0]?.stepId !== ab.from ||
    ab.variants.some(
      ({ value, checked }) =>
        !checked &&
        shown?.variants.some(
          (one) => one.ran && sameValue(one.value, value),
        ) === true,
    )
  );
}

export function newTaskNoteOf(
  { inWorktree }: RunAgainView,
  keeps: boolean,
): string | null {
  const parts = [
    keeps ? " starts from the first step" : null,
    inWorktree ? " runs the flow without the changes made here" : null,
  ].filter((part) => part !== null);
  return parts.length === 0 ? null : `A new task${parts.join(" and")}.`;
}

export function againInNewTaskOf(
  { newTask, ab: shown }: RunAgainView,
  ab: AbAgain | null,
): RunAgainView["newTask"] {
  if (ab === null || shown === null) return newTask;
  const [first] = Object.keys(newTask.inputs ?? {});
  const goal = ab.goal.trim();
  const typed =
    first === undefined || goal === "" || goal === shown.goal.trim()
      ? {}
      : { [first]: goal };
  const checked = ab.variants
    .filter((variant) => variant.checked)
    .map(({ value }) => value);
  return {
    ...newTask,
    inputs: {
      ...newTask.inputs,
      ...typed,
      [shown.input]: JSON.stringify(checked),
    },
  };
}

export function startsOf(view: RunAgainView, refusal: string | null): boolean {
  return refusal === null && (view.code?.blocked ?? null) === null;
}

export function againNoteOf(reason: AgainReason, earlier: number): string {
  switch (reason) {
    case "unchanged":
      return `unchanged, keeps its ${runNumberLabel(earlier)} result`;
    case "skipped":
      return `skipped in ${runNumberLabel(earlier)}, stays skipped`;
    case "changed":
      return "changed in this flow";
    case "input":
      return "one of its inputs changed";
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

export function modifiedRefusalOf(view: RunAgainView): string | null {
  if (launchRefusalOf(view) !== null) return null;
  if (!view.changed) return messageOf("FLOW.RUN_AGAIN_UNCHANGED").text;
  return view.unchanged ? messageOf("FLOW.RUN_AGAIN_NOT_REACHED").text : null;
}

export function launchLabelOf(checked: number): string {
  return `Launch ${formatCounted(checked, VARIANT)}`;
}

export function variantColumnsOf(variants: readonly AbVariant[]): string[] {
  const keys = new Set<string>();
  for (const { value } of variants) {
    if (typeof value !== "string") {
      for (const key of Object.keys(value)) {
        if (key !== BUDGET_FIELD) keys.add(key);
      }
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
  cells: VariantCells,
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
    budget: null,
  }));
}

export function listedRowsOf(items: readonly ListedItem[]): VariantRow[] {
  return items.map(({ value, label, budget }) => ({
    value,
    label,
    ran: false,
    checked: true,
    budget,
  }));
}

function sameValue(
  one: VariantRow["value"],
  other: VariantRow["value"],
): boolean {
  return JSON.stringify(one) === JSON.stringify(other);
}

function isVariantValue(value: unknown): value is VariantRow["value"] {
  return (
    typeof value === "string" ||
    (typeof value === "object" && value !== null && !Array.isArray(value))
  );
}

export function keptRowsOf(
  items: readonly ListedItem[],
  kept: string,
): VariantRow[] {
  const listed = listedRowsOf(items);
  if (kept === "") return listed;
  const parsed: unknown = JSON.parse(kept);
  const values = Array.isArray(parsed) ? parsed.filter(isVariantValue) : [];
  const typed = values.filter(
    (value) => !listed.some((row) => sameValue(row.value, value)),
  );
  return [
    ...listed.map((row) => ({
      ...row,
      checked: values.some((value) => sameValue(row.value, value)),
    })),
    ...typed.map((value) => ({
      value,
      label: typeof value === "string" ? value : Object.values(value).join(" "),
      ran: false,
      checked: true,
      budget: null,
    })),
  ];
}

export function toggledRows(
  rows: readonly VariantRow[],
  at: number,
): VariantRow[] {
  return rows.map((row, index) =>
    index === at ? { ...row, checked: !row.checked } : row,
  );
}

export function addedRows(
  rows: readonly VariantRow[],
  {
    columns,
    cells,
    budget,
  }: {
    columns: readonly string[];
    cells: VariantCells;
    budget: Budget | null;
  },
): VariantRow[] {
  return [
    ...rows,
    {
      value: newVariantOf(columns, cells),
      label: Object.values(cells).join(" "),
      ran: false,
      checked: true,
      budget,
    },
  ];
}

export function isBlankVariant(cells: VariantCells): boolean {
  return Object.values(cells).every((cell) => cell.trim() === "");
}

export function withTypedRow(
  rows: readonly VariantRow[],
  {
    cells,
    ...added
  }: {
    columns: readonly string[];
    cells: VariantCells | null;
    budget: Budget | null;
  },
): VariantRow[] {
  return cells === null || isBlankVariant(cells)
    ? [...rows]
    : addedRows(rows, { ...added, cells });
}

export function budgetTextOf(budget: Budget | null): string | null {
  if (budget === null) return null;
  const parts = [
    budget.minutes === null ? null : `${formatCount(budget.minutes)} min`,
    budget.tokens === null
      ? null
      : `${formatCompactCount(budget.tokens)} tokens`,
  ].filter((part) => part !== null);
  return parts.length === 0 ? null : parts.join(", ");
}

export function budgetSummaryOf(rows: readonly VariantRow[]): BudgetSummary {
  const texts = rows.map(({ budget }) => budgetTextOf(budget));
  const shown = new Set(texts);
  if (texts.every((text) => text === null)) return { each: null, cells: null };
  const [first] = texts;
  return shown.size === 1 && first !== undefined && first !== null
    ? { each: `each: ${first}`, cells: null }
    : { each: null, cells: texts.map((text) => text ?? "no budget") };
}

export function listValueOf(rows: readonly VariantRow[]): string {
  return JSON.stringify(
    rows.filter(({ checked }) => checked).map(({ value }) => value),
  );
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
