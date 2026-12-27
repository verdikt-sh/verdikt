import type { FlowSummary } from "@repo/sdk";
import { filledLabels, type Label, sameLabel } from "@repo/sdk/label";

import { defaultOf } from "~/lib/flow-input";

export type DraftLabelChange = {
  set: readonly Label[];
  remove: readonly string[];
};

type LabelledFlow = Pick<FlowSummary, "labels" | "inputs" | "token">;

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

export function labelsOfPrompt(flow: LabelledFlow, prompt: string): Label[] {
  const argument = prompt.trim().slice(flow.token.length).trim();
  const values = Object.fromEntries(
    flow.inputs.map((input, index) => [
      input.name,
      index === 0 && argument !== "" ? argument : (defaultOf(input) ?? ""),
    ]),
  );
  return filledLabels(flow.labels, values).labels;
}

export function otherLabels(
  current: readonly Label[],
  next: readonly Label[],
): { current: Label[]; next: Label[] } {
  const others = next.flatMap((label) => {
    const known = current.find(({ key }) => key === label.key);
    return known === undefined || sameLabel(known, label)
      ? []
      : [{ known, label }];
  });
  return {
    current: others.map(({ known: { key, value } }) => ({ key, value })),
    next: others.map(({ label }) => label),
  };
}
