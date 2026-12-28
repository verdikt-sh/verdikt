import type { FlowSummary } from "@repo/sdk";
import { filledLabels, type Label } from "@repo/sdk/label";

export type DraftLabelChange = {
  set: readonly Label[];
  remove: readonly string[];
};

export interface FlowSetLabel extends Label {
  by: string | null;
}

export interface TakenKey {
  key: string;
  field: string | null;
}

export function withDraftLabels(
  labels: readonly Label[],
  { set, remove }: DraftLabelChange,
): Label[] {
  const next = new Map(labels.map((label) => [label.key, label]));
  for (const key of remove) {
    next.delete(key);
  }
  for (const { key, value } of set) {
    next.set(key, { key, value });
  }
  return [...next.values()].toSorted((one, other) =>
    one.key < other.key ? -1 : 1,
  );
}

export function takenKeys({
  labels,
  inputs,
}: Pick<FlowSummary, "labels" | "inputs">): TakenKey[] {
  return labels.map(({ key, value }) => {
    const input =
      value.kind === "input"
        ? inputs.find(({ name }) => name === value.name)
        : undefined;
    return {
      key,
      field: input === undefined ? null : (input.label ?? input.name),
    };
  });
}

export function labelKeyFedBy(
  { labels }: Pick<FlowSummary, "labels">,
  input: string,
): string | null {
  const fed = labels.find(
    ({ value }) => value.kind === "input" && value.name === input,
  );
  return fed?.key ?? null;
}

export function pickedBeside(
  picked: readonly Label[],
  taken: readonly TakenKey[],
): Label[] {
  return picked.filter(({ key }) => !taken.some((one) => one.key === key));
}

export function flowSetLabels(
  { labels: templates }: Pick<FlowSummary, "labels">,
  values: Readonly<Record<string, string>>,
): FlowSetLabel[] {
  const { labels } = filledLabels(templates, values);
  return templates.flatMap(({ key, value }): FlowSetLabel[] =>
    value.kind === "output"
      ? [{ key, value: null, by: value.step }]
      : labels
          .filter((label) => label.key === key)
          .map((label) => ({ ...label, by: null })),
  );
}
