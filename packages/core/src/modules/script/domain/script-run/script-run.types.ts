export const SCRIPT_NAMES = ["launch", "teardown"] as const;

export type ScriptName = (typeof SCRIPT_NAMES)[number];

export function isScriptName(value: string): value is ScriptName {
  return SCRIPT_NAMES.some((name) => name === value);
}
