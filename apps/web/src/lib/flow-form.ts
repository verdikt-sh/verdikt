import type {
  FilledInputs,
  FlowDetail,
  FlowInput,
  InputType,
  StartBranch,
} from "@repo/sdk";
import type { StartPreferences } from "@repo/sdk/start-choice";

import { asksValue, defaultOf } from "~/lib/flow-input";
import { formatCount } from "~/lib/format";
import type { Space } from "~/lib/in-space";
import { messageOf } from "~/lib/messages";
import { isTooLong, PROMPT_LIMIT } from "~/lib/prompt-limit";
import { listedRowsOf, listValueOf } from "~/lib/run-again";

export type FormValues = Readonly<Record<string, string>>;

export type StartLike = {
  taskId: string;
  repoId: string;
  branch: StartBranch | null;
  choice: StartPreferences;
  space: Space;
  secrets: readonly string[];
  stepsAgent: string | null;
  agents: readonly string[];
};

export type FlowFill = {
  values: FormValues;
  text: string;
  like?: StartLike;
};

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
  | "skill"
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
  skill: "skill",
} as const satisfies Record<InputType, FormControl>;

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

export function takesPrompt(input: FlowInput): boolean {
  return controlOf(input) === "textarea" && !input.secret;
}

function namesSkills(input: FlowInput): boolean {
  return takesPrompt(input) || controlOf(input) === "skill";
}

export function offersSkills(
  known: Pick<FlowDetail, "launchAsk" | "inputs"> | null,
): boolean {
  return (
    known !== null &&
    (known.launchAsk === "text" || known.inputs.some(namesSkills))
  );
}

export function offersValues(input: FlowInput): boolean {
  return input.suggests && !input.secret;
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

export function waitsForSource(input: FlowInput): boolean {
  return input.types.includes("branch") && defaultOf(input) === null;
}

export function initialValuesOf({
  inputs,
  source,
}: Pick<FlowDetail, "inputs" | "source">): FormValues {
  return Object.fromEntries(
    inputs.map((input) => [input.name, startOf(input, source) ?? ""]),
  );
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
