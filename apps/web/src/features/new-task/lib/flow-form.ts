import type { FilledInputs, FlowDetail, FlowInput, InputType } from "@repo/sdk";

import { isTooLong, PROMPT_LIMIT } from "~/features/new-task/lib/composer";
import { asksValue, defaultOf } from "~/lib/flow-input";
import { formatCount } from "~/lib/format";
import { messageOf } from "~/lib/messages";
import { listedRowsOf, listValueOf } from "~/lib/run-again";

export type FormValues = Readonly<Record<string, string>>;

export type FlowFill = { values: FormValues; text: string; early: string };

export type FormControl =
  | "switch"
  | "choice"
  | "number"
  | "date"
  | "textarea"
  | "url"
  | "code"
  | "model"
  | "variants"
  | "text";

const CONTROLS = {
  switch: "switch",
  choice: "choice",
  number: "number",
  date: "date",
  prompt: "textarea",
  list: "variants",
  url: "url",
  path: "code",
  file: "code",
  branch: "code",
  text: "text",
  member: "text",
  model: "model",
} as const satisfies Record<InputType, FormControl>;

const TYPED_IN: ReadonlySet<FormControl> = new Set([
  "textarea",
  "text",
  "code",
  "url",
]);

const LINE_BREAKS = /\s*[\r\n]+\s*/gu;

const SWITCH_OFF = "false";

const WEB_ADDRESS = /^https?:\/\/\S+$/iu;

export function controlOf(input: FlowInput): FormControl {
  const [type] = input.types;
  if (input.types.includes("prompt")) {
    return "textarea";
  }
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
  if (controlOf(input) === "variants" && input.items !== null) {
    return listValueOf(listedRowsOf(input.items));
  }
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

export function oneLineOf(text: string): string {
  return text.replace(LINE_BREAKS, " ");
}

function firstTypedIn(inputs: readonly FlowInput[]): FlowInput | null {
  return inputs.find((input) => TYPED_IN.has(controlOf(input))) ?? null;
}

export function landingOf(
  { inputs }: Pick<FlowDetail, "inputs">,
  { early }: Pick<FlowFill, "early">,
): string | null {
  return early === "" ? null : (firstTypedIn(inputs)?.name ?? null);
}

export function landedOf(
  flow: Pick<FlowDetail, "inputs" | "source" | "launchAsk">,
  fill: FlowFill,
): FlowFill {
  const { text, values, early } = fill;
  if (early === "") {
    return fill;
  }
  if (flow.launchAsk === "text") {
    return { values, text: text + early, early: "" };
  }
  const into = firstTypedIn(flow.inputs);
  if (into === null) {
    return { values, text, early: "" };
  }
  const held = values[into.name] ?? startOf(into, flow.source) ?? "";
  const typed = controlOf(into) === "textarea" ? early : oneLineOf(early);
  return {
    text,
    values: { ...values, [into.name]: held + typed },
    early: "",
  };
}

function valueOf(values: FormValues, { name }: FlowInput): string {
  return (values[name] ?? "").trim();
}

function reasonsOf(
  inputs: readonly FlowInput[],
  reasonOf: (input: FlowInput) => string | null,
): FormValues {
  return Object.fromEntries(
    inputs.flatMap((input) => {
      const reason = reasonOf(input);
      return reason === null ? [] : [[input.name, reason]];
    }),
  );
}

function isWebAddress(value: string): boolean {
  return WEB_ADDRESS.test(value) && URL.canParse(value);
}

export function unmetOf(
  { token, inputs }: Pick<FlowDetail, "token" | "inputs">,
  values: FormValues,
): FormValues {
  return reasonsOf(inputs, (input) => {
    const value = valueOf(values, input);
    if (value === "") {
      return asksValue(input)
        ? messageOf("FLOW_FORM.MISSING", { flow: token, input: labelOf(input) })
            .text
        : null;
    }
    return controlOf(input) === "url" && !isWebAddress(value)
      ? messageOf("FLOW_FORM.NOT_URL").text
      : null;
  });
}

function boundsReasonOf(
  { min, max }: Pick<FlowInput, "min" | "max">,
  value: number,
): string | null {
  if (max !== null && value > max) {
    return messageOf("FLOW_FORM.AT_MOST", { max: formatCount(max) }).text;
  }
  return min !== null && value < min
    ? messageOf("FLOW_FORM.AT_LEAST", { min: formatCount(min) }).text
    : null;
}

export function refusedOf(
  inputs: readonly FlowInput[],
  values: FormValues,
): FormValues {
  return reasonsOf(inputs, (input) => {
    const value = valueOf(values, input);
    const control = controlOf(input);
    if (control === "variants" && value === listValueOf([])) {
      return messageOf("FLOW_FORM.NO_VARIANT").text;
    }
    if (isTooLong(value)) {
      return messageOf("FLOW_FORM.TOO_LONG", { limit: PROMPT_LIMIT }).text;
    }
    return control === "number" && value !== ""
      ? boundsReasonOf(input, Number(value))
      : null;
  });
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
