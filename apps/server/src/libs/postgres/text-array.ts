import { type RawBuilder, sql } from "kysely";

function quoted(value: string): string {
  const escaped = value.replaceAll("\\", "\\\\").replaceAll('"', '\\"');
  return `"${escaped}"`;
}

export function textArray(values: readonly string[]): RawBuilder<string[]> {
  const literal = `{${values.map(quoted).join(",")}}`;
  return sql`${literal}::text[]`;
}
