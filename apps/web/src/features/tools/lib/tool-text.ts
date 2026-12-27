import type { StartSecret, ToolInput, ToolSummary } from "@repo/sdk";

type Commanded = Pick<ToolSummary, "name" | "inputs">;

const PLAIN_WORD = /^[\w@%+=:,./-]+$/u;

const SECRET_PLACES: Partial<Record<StartSecret["found"], string>> = {
  device: "Settings › Secrets",
  shell: "your shell",
  "env-file": ".env",
};

export function secretPlaceOf({
  found,
}: Pick<StartSecret, "found">): string | null {
  return SECRET_PLACES[found] ?? null;
}

export function folderOf(name: string): string | null {
  const end = name.lastIndexOf("/");
  return end === -1 ? null : name.slice(0, end);
}

export function ownNameOf(name: string): string {
  return name.slice(name.lastIndexOf("/") + 1);
}

function shellWord(value: string): string {
  return PLAIN_WORD.test(value) ? value : `'${value.replaceAll("'", `'\\''`)}'`;
}

function optionOf({ name, type }: ToolInput): string {
  return type === "switch" ? `--${name}` : `--${name} <${name}>`;
}

function requiredOf({ inputs }: Commanded): ToolInput[] {
  return inputs.filter(({ required }) => required);
}

export function commandOf(tool: Commanded): string {
  return [
    '"$VERDIKT_COMMAND" tool run',
    shellWord(tool.name),
    ...requiredOf(tool).map(optionOf),
  ].join(" ");
}

export function flowStepOf(tool: Commanded): string {
  const inputs = requiredOf(tool);
  return [
    `- tool: ${tool.name}`,
    ...(inputs.length === 0 ? [] : ["  with:"]),
    ...inputs.map(({ name }) => `    ${name}: \${{ inputs.${name} }}`),
    "",
  ].join("\n");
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

export function secretNotFoundText({
  envFileOf,
  envFileUnreadable,
}: {
  envFileOf: string | null;
  envFileUnreadable: boolean;
}): string {
  if (envFileOf === null) return "Not in Settings › Secrets";
  return envFileUnreadable
    ? `Not in Settings › Secrets, and the .env of ${envFileOf} could not be read`
    : `Not in Settings › Secrets, nor in the .env of ${envFileOf}`;
}
