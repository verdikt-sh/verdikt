export type FrontmatterField = { key: string; value: string };

export type Frontmatter = {
  fields: readonly FrontmatterField[];
  body: string;
};

const FENCE = "---";
const FULL_COMMIT = /^[0-9a-f]{12,}$/i;
const SHORT_COMMIT = 7;
const FIELD = /^([\w-]+):\s*(.*)$/;
const QUOTED = /^(["'])(.*)\1$/;
const ORDER = ["type", "status", "date", "branch", "commit"];

function rankOf(key: string): number {
  const rank = ORDER.indexOf(key);
  return rank === -1 ? ORDER.length : rank;
}

function fieldOf(line: string): FrontmatterField | null {
  const match = FIELD.exec(line);
  const key = match?.[1];
  const value = match?.[2]?.trim().replace(QUOTED, "$2") ?? "";
  return key === undefined || value === "" ? null : { key, value };
}

export function frontmatterOf(text: string): Frontmatter {
  const lines = text.split("\n");
  if (lines[0]?.trimEnd() !== FENCE) return { fields: [], body: text };
  const close = lines.findIndex(
    (line, index) => index > 0 && line.trimEnd() === FENCE,
  );
  if (close === -1) return { fields: [], body: text };
  const fields = lines
    .slice(1, close)
    .flatMap((line) => fieldOf(line) ?? [])
    .map((field, index) => ({ field, index }))
    .toSorted(
      (a, b) => rankOf(a.field.key) - rankOf(b.field.key) || a.index - b.index,
    )
    .map(({ field }) => field);
  const body = lines
    .map((line, index) => (index <= close ? "" : line))
    .join("\n");
  return { fields, body };
}

export function shownValue(field: FrontmatterField): string {
  return field.key === "commit" && FULL_COMMIT.test(field.value)
    ? field.value.slice(0, SHORT_COMMIT)
    : field.value;
}
