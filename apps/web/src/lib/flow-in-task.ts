import type { FilledInputs, FlowInput, FlowSummary } from "@repo/sdk";
import { filledLabels, type Label, sameLabel } from "@repo/sdk/label";

import {
  controlOf,
  type FormValues,
  pickedOf,
  refusedOf,
  unmetOf,
} from "~/lib/flow-form";

type LabelledFlow = Pick<FlowSummary, "labels" | "inputs" | "token">;

export type LabelChange = { from: Label; to: Label };

export type FlowInTask = {
  prompt: string;
  inputs: FilledInputs;
  fields: FlowInput[];
  values: FormValues;
  chosen: Label[];
  changes: LabelChange[];
  others: LabelChange[];
  inOwnTask: { prompt: string; inputs: FilledInputs };
};

export function hasLabelOf(
  { labels }: Pick<FlowSummary, "labels">,
  kind: "text" | "input",
): boolean {
  return labels.some(({ value }) => value.kind === kind);
}

function changesTo(
  next: readonly Label[],
  labels: readonly Label[],
): LabelChange[] {
  return next.flatMap((to) => {
    const from = labels.find(({ key }) => key === to.key);
    return from === undefined || sameLabel(from, to)
      ? []
      : [{ from: { key: from.key, value: from.value }, to }];
  });
}

function isTaken(
  { token }: Pick<FlowSummary, "token">,
  { input, value }: { input: FlowInput; value: string },
): boolean {
  const control = controlOf(input);
  if (control === "choice") {
    const picked = input.many ? pickedOf(value) : [value];
    return picked.every((one) => input.options.includes(one));
  }
  if (control === "variants" || control === "skill" || control === "switch") {
    return false;
  }
  if (control === "number" && !Number.isFinite(Number(value))) {
    return false;
  }
  const given = { [input.name]: value };
  return (
    Object.keys(unmetOf({ token, inputs: [input] }, given)).length === 0 &&
    Object.keys(refusedOf([input], given)).length === 0
  );
}

function taskValuesOf(
  flow: LabelledFlow,
  labels: readonly Label[],
): FormValues {
  return Object.fromEntries(
    flow.inputs.flatMap((input) => {
      const value =
        flow.labels
          .filter(
            (label) =>
              label.value.kind === "input" && label.value.name === input.name,
          )
          .map(({ key }) => labels.find((label) => label.key === key)?.value)
          .find((one) => typeof one === "string") ?? null;
      return value !== null && isTaken(flow, { input, value })
        ? [[input.name, value]]
        : [];
    }),
  );
}

function chosenLabelsOf(
  { labels }: Pick<FlowSummary, "labels">,
  chosen: FormValues,
): Label[] {
  return filledLabels(
    labels.filter(
      ({ value }) => value.kind === "input" && value.name in chosen,
    ),
    chosen,
  ).labels;
}

export function givenByName(
  { token, inputs }: Pick<FlowSummary, "token" | "inputs">,
  sent: FlowInTask["inOwnTask"],
): FormValues {
  const [first] = inputs;
  const argument = sent.prompt.trim().slice(token.length).trim();
  if (sent.inputs !== null || first === undefined || argument === "") {
    return sent.inputs ?? {};
  }
  return { [first.name]: argument };
}

export function flowInTaskOf(
  flow: LabelledFlow,
  {
    prompt,
    labels,
    edited,
    byName,
  }: {
    prompt: string;
    labels: readonly Label[];
    edited: FormValues;
    byName: boolean;
  },
): FlowInTask {
  const argument = prompt.trim().slice(flow.token.length).trim();
  const typed = Object.fromEntries(
    flow.inputs
      .slice(0, argument === "" ? 0 : 1)
      .map(({ name }) => [name, argument]),
  );
  const ofTask = taskValuesOf(flow, labels);
  const fields = flow.inputs.filter(
    ({ name }) => name in ofTask && !(name in typed),
  );
  const shown = Object.fromEntries(
    fields.map(({ name }) => [name, ofTask[name] ?? ""]),
  );
  const changed = Object.fromEntries(
    fields.flatMap(({ name }) => {
      const value = (edited[name] ?? "").trim();
      return value === "" || value === shown[name] ? [] : [[name, value]];
    }),
  );
  const chosen = chosenLabelsOf(flow, { ...typed, ...changed });
  const sentWith = (named: FormValues): FlowInTask["inOwnTask"] =>
    Object.keys(named).length === 0
      ? { prompt, inputs: null }
      : { prompt: flow.token, inputs: { ...typed, ...named } };
  const seen = { ...shown, ...changed };
  return {
    ...sentWith(byName ? seen : changed),
    inOwnTask: sentWith(seen),
    fields,
    values: { ...shown, ...edited },
    chosen,
    changes: changesTo(chosen, labels),
    others: changesTo(
      filledLabels(
        flow.labels.filter(({ value }) => value.kind === "text"),
        {},
      ).labels,
      labels,
    ),
  };
}
