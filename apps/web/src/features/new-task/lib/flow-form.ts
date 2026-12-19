import type { FilledInputs, FlowDetail, FlowInput, InputType } from "@repo/sdk";

import { asksValue, defaultOf } from "~/lib/flow-input";
import { messageOf } from "~/lib/messages";

export type FormValues = Readonly<Record<string, string>>;

export type FormControl =
  | "switch"
  | "choice"
  | "number"
  | "date"
  | "textarea"
  | "url"
  | "code"
  | "model"
  | "text";

const CONTROLS = {
  switch: "switch",
  choice: "choice",
  number: "number",
  date: "date",
  prompt: "textarea",
  list: "textarea",
  url: "url",
  path: "code",
  file: "code",
  branch: "code",
  text: "text",
  member: "text",
  model: "model",
} as const satisfies Record<InputType, FormControl>;

const SWITCH_OFF = "false";

export function controlOf(input: FlowInput): FormControl {
  const [type] = input.types;
  if (input.types.length !== 1 || type === undefined) {
    return "text";
  }
  if (type === "choice" && input.options.length === 0) {
    return "text";
  }
  return CONTROLS[type];
}

export function labelOf(input: FlowInput): string {
  return input.label ?? input.name;
}

function startOf(
  input: FlowInput,
  source: FlowDetail["source"],
): string | null {
  const value = defaultOf(input);
  if (value !== null) {
    return value;
  }
  if (controlOf(input) === "switch") {
    return SWITCH_OFF;
  }
  return input.types.includes("branch") && source?.kind === "base"
    ? source.ref
    : null;
}

export function initialValuesOf({
  inputs,
  source,
}: Pick<FlowDetail, "inputs" | "source">): FormValues {
  return Object.fromEntries(
    inputs.map((input) => [input.name, startOf(input, source) ?? ""]),
  );
}

export function missingOf(
  { token, inputs }: Pick<FlowDetail, "token" | "inputs">,
  values: FormValues,
): FormValues {
  return Object.fromEntries(
    inputs
      .filter(
        (input) => asksValue(input) && (values[input.name] ?? "").trim() === "",
      )
      .map((input) => [
        input.name,
        messageOf("FLOW_FORM.MISSING", { flow: token, input: labelOf(input) })
          .text,
      ]),
  );
}

export function filledOf(
  inputs: readonly FlowInput[],
  values: FormValues,
): NonNullable<FilledInputs> {
  return Object.fromEntries(
    inputs.flatMap((input) => {
      const value = (values[input.name] ?? "").trim();
      return value === "" ? [] : [[input.name, value]];
    }),
  );
}

export function pickedOf(value: string): string[] {
  return value
    .split(",")
    .map((one) => one.trim())
    .filter((one) => one !== "");
}

export function toggled({
  value,
  option,
  options,
}: {
  value: string;
  option: string;
  options: readonly string[];
}): string {
  const picked = new Set(pickedOf(value));
  if (picked.has(option)) {
    picked.delete(option);
  } else {
    picked.add(option);
  }
  return options.filter((one) => picked.has(one)).join(", ");
}
