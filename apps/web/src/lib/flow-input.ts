import type { FlowInput } from "@repo/sdk";

export type InputNeed =
  | { kind: "required" }
  | { kind: "optional" }
  | { kind: "default"; value: string };

export const NEED_LABELS = {
  required: "required",
  optional: "optional",
} as const satisfies Record<Exclude<InputNeed["kind"], "default">, string>;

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

export function inputTypeOf(input: Pick<FlowInput, "types">): string {
  return input.types.length === 1
    ? (input.types[0] ?? "")
    : `[${input.types.join(", ")}]`;
}
