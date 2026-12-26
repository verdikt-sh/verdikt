import type { FlowInput, InputType } from "@repo/sdk";

import { skillPickIn } from "~/lib/skill-pick";

export type InputNeed =
  | { kind: "required" }
  | { kind: "optional" }
  | { kind: "default"; value: string };

export const NEED_LABELS = {
  required: "required",
  optional: "optional",
} as const satisfies Record<Exclude<InputNeed["kind"], "default">, string>;

const TYPE_WORDS = {
  prompt: "Long text",
  text: "Text",
  number: "Number",
  choice: "Choice",
  path: "Path",
  member: "Member",
  model: "Model",
  date: "Date",
  url: "Link",
  list: "List",
  switch: "On or off",
  file: "File",
  branch: "Branch",
  skill: "Skill",
} as const satisfies Record<InputType, string>;

export function defaultOf(input: Pick<FlowInput, "default">): string | null {
  return input.default === "" ? null : input.default;
}

export function inputNeedOf(
  input: Pick<FlowInput, "required" | "default">,
): InputNeed {
  const value = defaultOf(input);
  if (value !== null) {
    return { kind: "default", value };
  }
  return { kind: input.required ? "required" : "optional" };
}

export function asksValue(
  input: Pick<FlowInput, "required" | "default">,
): boolean {
  return inputNeedOf(input).kind === "required";
}

export function inputNeedLabel(need: InputNeed): string {
  return need.kind === "default"
    ? `default ${need.value}`
    : NEED_LABELS[need.kind];
}

export function inputValueWords(
  { types }: Pick<FlowInput, "types">,
  value: string,
): string {
  if (types.includes("skill")) {
    return `/${skillPickIn(value)?.skill ?? value}`;
  }
  if (!types.includes("switch") || (value !== "true" && value !== "false")) {
    return value;
  }
  return value === "true" ? "On" : "Off";
}

export function inputTypeWords(
  input: Pick<FlowInput, "types" | "options" | "many">,
): string {
  if (input.options.length > 0) {
    return `${input.many ? "Any of" : "One of"} ${input.options.join(", ")}`;
  }
  const [first = "", ...others] = input.types.map((type) => TYPE_WORDS[type]);
  return [first, ...others.map((words) => words.toLowerCase())].join(" or ");
}
