import type { ToolCall, ToolGiven, ToolInput } from "@repo/sdk";

import { formatNames } from "~/lib/format";

export type ToolValues = Readonly<Record<string, string>>;

export const ARGUMENTS = "";

const NUMBER = /^-?(?:\d+(?:\.\d+)?|\.\d+)$/u;

const LINE = /\r?\n/u;

export function valueOf(input: ToolInput, typed: ToolValues): string {
  return (
    typed[input.name] ??
    input.default ??
    (input.type === "switch" ? "false" : "")
  );
}

function filledIn(input: ToolInput, typed: ToolValues): string[] {
  const value = valueOf(input, typed);
  return (input.many ? value.split(LINE) : [value])
    .map((one) => one.trim())
    .filter((one) => one !== "");
}

function isLeftOut(input: ToolInput, filled: readonly string[]): boolean {
  return input.type === "switch"
    ? filled[0] === "false" && input.default !== "true"
    : filled.length === 0 && input.default === null;
}

export function givenOf(
  inputs: readonly ToolInput[],
  typed: ToolValues,
): ToolGiven {
  if (inputs.length === 0) {
    const lines = (typed[ARGUMENTS] ?? "").split(LINE);
    return { values: {}, arguments: lines.filter((line) => line !== "") };
  }
  return {
    values: Object.fromEntries(
      inputs.flatMap((input) => {
        const filled = filledIn(input, typed);
        return isLeftOut(input, filled) ? [] : [[input.name, filled]];
      }),
    ),
    arguments: [],
  };
}

export function leftEmptyOf({ masked }: ToolCall["given"]): string[] {
  return [...masked.values, ...(masked.arguments ? [ARGUMENTS] : [])];
}

export function typedOf(
  inputs: readonly ToolInput[],
  given: ToolCall["given"],
): ToolValues {
  const leftEmpty = leftEmptyOf(given);
  if (inputs.length === 0) {
    return {
      [ARGUMENTS]: leftEmpty.includes(ARGUMENTS)
        ? ""
        : given.arguments.join("\n"),
    };
  }
  return Object.fromEntries(
    inputs.map(({ name, type }) => [
      name,
      (leftEmpty.includes(name) ? undefined : given.values[name]?.join("\n")) ??
        (type === "switch" ? "false" : ""),
    ]),
  );
}

function mismatchOf(
  { type, options, min, max }: ToolInput,
  value: string,
): string | null {
  if (type === "choice" && !options.includes(value)) {
    return `Pick among ${formatNames(options)}.`;
  }
  if (type !== "number") return null;
  if (!NUMBER.test(value)) return "Type a number.";
  if (min !== null && Number(value) < min) return `At least ${String(min)}.`;
  return max !== null && Number(value) > max ? `At most ${String(max)}.` : null;
}

export function valueProblem(
  input: ToolInput,
  typed: ToolValues,
): string | null {
  const filled = filledIn(input, typed);
  if (filled.length === 0) {
    return input.required ? `The tool needs ${input.name}.` : null;
  }
  return (
    filled
      .map((value) => mismatchOf(input, value))
      .find((problem) => problem !== null) ?? null
  );
}

export function rangeText({
  min,
  max,
}: Pick<ToolInput, "min" | "max">): string | null {
  if (min !== null && max !== null) {
    return `From ${String(min)} to ${String(max)}`;
  }
  if (min !== null) return `At least ${String(min)}`;
  return max === null ? null : `At most ${String(max)}`;
}

export function givenText({ values, arguments: rest }: ToolGiven): string {
  return [...Object.values(values).flat(), ...rest].join(", ");
}
