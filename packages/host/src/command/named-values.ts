import { mistyped } from "@repo/host/command/command-refusal";

export interface NamedValuesPlace {
  readonly option: string;
  readonly help: string;
}

export function namedValues(
  given: readonly string[],
  { option, help }: NamedValuesPlace,
): Record<string, string> {
  const values = new Map<string, string>();
  for (const pair of given) {
    const equals = pair.indexOf("=");
    if (equals < 1) {
      throw mistyped(`--${option} takes name=value, not "${pair}".`, help);
    }
    const name = pair.slice(0, equals);
    if (values.has(name)) {
      throw mistyped(`--${option} names "${name}" twice.`, help);
    }
    values.set(name, pair.slice(equals + 1));
  }
  return Object.fromEntries(values);
}
