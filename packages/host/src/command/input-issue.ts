export interface FieldIssue {
  readonly field: string;
  readonly text: string;
}

const NAMES: ReadonlyMap<string, string> = new Map([
  ["body", "comment"],
  ["orgId", "organization"],
  ["permissionMode", "permission"],
  ["repoId", "repo"],
  ["startRef", "branch"],
  ["value", "value"],
]);
const NOT_ACCEPTED = "This is not accepted.";

function textAt(issue: unknown, name: string): string | null {
  const value: unknown = Reflect.get(Object(issue), name);
  return typeof value === "string" ? value : null;
}

function numberAt(issue: unknown, name: string): string {
  return String(Reflect.get(Object(issue), name));
}

function keysOf(issue: unknown): string[] {
  const path: unknown = Reflect.get(Object(issue), "path");
  return (Array.isArray(path) ? path : []).flatMap((part: unknown) => {
    const key: unknown =
      typeof part === "object" && part !== null
        ? Reflect.get(part, "key")
        : part;
    return typeof key === "string" ? [key] : [];
  });
}

function wordOf(key: string): string {
  return (
    NAMES.get(key) ??
    key.replaceAll(/[A-Z]/gu, (letter) => ` ${letter.toLowerCase()}`)
  );
}

function orOf(values: readonly string[]): string {
  const last = values.at(-1) ?? "";
  return values.length < 2
    ? last
    : `${values.slice(0, -1).join(", ")} or ${last}`;
}

function sizeSaid(
  issue: unknown,
  { word, way }: { word: string; way: "minimum" | "maximum" },
): string {
  const size = numberAt(issue, way);
  const origin = textAt(issue, "origin");
  const bound = way === "minimum" ? "at least" : "at most";
  if (origin === "string") {
    return way === "minimum" && size === "1"
      ? `The ${word} is empty.`
      : `The ${word} takes ${bound} ${size} characters.`;
  }
  return origin === "array"
    ? `Give ${bound} ${size} ${word}.`
    : `The ${word} must be ${bound} ${size}.`;
}

function said(issue: unknown, word: string): string | null {
  const code = textAt(issue, "code");
  if (code === "too_small" || code === "too_big") {
    return sizeSaid(issue, {
      word,
      way: code === "too_small" ? "minimum" : "maximum",
    });
  }
  const values: unknown = Reflect.get(Object(issue), "values");
  if (code === "invalid_value" && Array.isArray(values)) {
    return `"${word}" takes ${orOf(values.map(String))}.`;
  }
  return code === "invalid_type" || code === "invalid_format"
    ? `The ${word} is not one Verdikt can read.`
    : null;
}

export function inputIssue(issue: unknown, input: unknown): FieldIssue {
  const keys = keysOf(issue);
  const [field = ""] = keys;
  const last = keys.at(-1) ?? field;
  const setting = textAt(input, "name");
  const word = last === "value" && setting !== null ? setting : wordOf(last);
  const message = textAt(issue, "message") ?? NOT_ACCEPTED;
  const text = word === "" ? null : said(issue, word);
  return {
    field,
    text: text ?? (word === "" ? message : `${word}: ${message}`),
  };
}
