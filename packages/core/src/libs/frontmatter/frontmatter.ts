export interface Frontmatter {
  fields: ReadonlyMap<string, string>;
  body: string;
}

type Chomping = "clip" | "strip" | "keep";

interface Block {
  style: "literal" | "folded";
  chomping: Chomping;
}

const OPENING_LINE = /^\uFEFF?---[ \t]*$/u;
const CLOSING_LINE = /^---[ \t]*$/u;
const KEY_LINE = /^([A-Za-z0-9_][\w.-]*)[ \t]*:(?:[ \t](.*))?$/u;
const BLOCK_HEADER = /^([|>])([+-]?)[ \t]*(?:#.*)?$/u;
const UNREADABLE_START = /^[[{&*!%@`,\]}|>]|^[-?](?:[ \t]|$)/u;
const NESTED_KEY = /:(?:[ \t]|$)/u;
const SINGLE_QUOTED = /^('(?:[^']|'')*')[ \t\n]*(?:#.*)?$/su;
const DOUBLE_QUOTED = /^("(?:[^"\\]|\\.)*")[ \t\n]*(?:#.*)?$/su;
const DOUBLE_ESCAPES: Readonly<Record<string, string>> = {
  n: "\n",
  t: "\t",
  r: "\r",
  "0": "\0",
  '"': '"',
  "\\": "\\",
  "/": "/",
  " ": " ",
};

function isBlankChar(char: string): boolean {
  return char === " " || char === "\t";
}

function trimmed(value: string): string {
  let start = 0;
  let end = value.length;
  while (start < end && isBlankChar(value.charAt(start))) {
    start += 1;
  }
  while (end > start && isBlankChar(value.charAt(end - 1))) {
    end -= 1;
  }
  return value.slice(start, end);
}

function isBlank(line: string): boolean {
  return trimmed(line) === "";
}

function isIndented(line: string): boolean {
  return /^[ \t]/u.test(line);
}

function indentOf(line: string): number {
  return line.search(/[^ ]/u);
}

function withoutComment(value: string): string {
  const comment = /(?:^|[ \t])#/u.exec(value);
  return trimmed(comment === null ? value : value.slice(0, comment.index));
}

function skipIndented(lines: readonly string[], start: number): number {
  let next = start;
  while (
    next < lines.length &&
    (isBlank(lines[next] ?? "") || isIndented(lines[next] ?? ""))
  ) {
    next += 1;
  }
  return next;
}

function chompingOf(sign: string): Chomping {
  if (sign === "-") {
    return "strip";
  }
  return sign === "+" ? "keep" : "clip";
}

function folded(lines: readonly string[]): string {
  let text = "";
  let pendingBreaks = 0;
  let previous: string | null = null;
  for (const line of lines) {
    if (line === "") {
      pendingBreaks += 1;
      continue;
    }
    if (previous === null) {
      text = "\n".repeat(pendingBreaks);
    } else if (isIndented(previous) || isIndented(line)) {
      text += "\n".repeat(pendingBreaks + 1);
    } else {
      text += pendingBreaks === 0 ? " " : "\n".repeat(pendingBreaks);
    }
    pendingBreaks = 0;
    previous = line;
    text += line;
  }
  return text;
}

function chomped(
  content: string,
  { trailing, chomping }: { trailing: number; chomping: Chomping },
): string {
  if (chomping === "strip") {
    return content;
  }
  const ended = content === "" ? "" : `${content}\n`;
  return chomping === "keep" ? `${ended}${"\n".repeat(trailing)}` : ended;
}

function withoutTrailingComments(
  lines: readonly string[],
  indent: number,
): readonly string[] {
  const start = lines.findIndex(
    (line) => line.startsWith("#", indentOf(line)) && indentOf(line) < indent,
  );
  return start !== -1 &&
    lines.slice(start).every((line) => withoutComment(line) === "")
    ? lines.slice(0, start)
    : lines;
}

function blockOf(below: readonly string[], block: Block): string | null {
  const first = below.map(indentOf).find((indent) => indent !== -1);
  const lines = withoutTrailingComments(below, first ?? 0);
  const indent = Math.min(
    ...lines
      .filter((line) => !isBlank(line) || indentOf(line) === first)
      .map(indentOf),
  );
  if (indent === 0) {
    return null;
  }
  const unindented = lines.map((line) => line.slice(indent));
  const content = unindented.slice(
    0,
    unindented.findLastIndex((line) => line !== "") + 1,
  );
  return chomped(
    block.style === "literal" ? content.join("\n") : folded(content),
    {
      trailing: unindented.length - content.length,
      chomping: block.chomping,
    },
  );
}

function foldedInside(quoted: string): string {
  return folded(quoted.split("\n")).slice(1, -1);
}

function hasUnreadableEscape(quoted: string): boolean {
  return [...quoted.matchAll(/\\(.)/gsu)].some(
    ([, code = ""]) => DOUBLE_ESCAPES[code] === undefined,
  );
}

function quotedOf(lines: readonly string[]): string | null {
  const text = lines.map(trimmed).join("\n");
  const isSingle = text.startsWith("'");
  const quoted = (isSingle ? SINGLE_QUOTED : DOUBLE_QUOTED).exec(text)?.[1];
  if (quoted === undefined) {
    return null;
  }
  if (isSingle) {
    return foldedInside(quoted).replaceAll("''", "'");
  }
  return hasUnreadableEscape(quoted)
    ? null
    : foldedInside(quoted).replaceAll(
        /\\(.)/gu,
        (_all, code: string) => DOUBLE_ESCAPES[code] ?? "",
      );
}

function flowScalarOf(lines: readonly string[]): string | null {
  const first = lines[0] ?? "";
  if (/^['"]/u.test(first)) {
    return quotedOf(lines);
  }
  return UNREADABLE_START.test(first)
    ? null
    : folded(lines.map(withoutComment));
}

function valueBelow(lines: readonly string[]): string | null {
  const start = lines.findIndex((line) => withoutComment(line) !== "");
  if (start === -1) {
    return null;
  }
  const [first = "", ...next] = lines.slice(start);
  const value = [trimmed(first), ...next];
  const isQuoted = /^['"]/u.test(value[0] ?? "");
  return !isQuoted &&
    value.some((line) => NESTED_KEY.test(withoutComment(line)))
    ? null
    : flowScalarOf(value);
}

function valueOf(raw: string, below: readonly string[]): string | null {
  const value = trimmed(raw);
  if (withoutComment(value) === "") {
    return valueBelow(below);
  }
  const header = BLOCK_HEADER.exec(value);
  return header === null
    ? flowScalarOf([value, ...below])
    : blockOf(below, {
        style: header[1] === "|" ? "literal" : "folded",
        chomping: chompingOf(header[2] ?? ""),
      });
}

function fieldsOf(lines: readonly string[]): Map<string, string> {
  const fields = new Map<string, string>();
  let index = 0;
  while (index < lines.length) {
    const key = KEY_LINE.exec(lines[index] ?? "");
    const next = skipIndented(lines, index + 1);
    const value =
      key === null ? null : valueOf(key[2] ?? "", lines.slice(index + 1, next));
    if (key !== null && value !== null) {
      fields.set(key[1] ?? "", value);
    }
    index = next;
  }
  return fields;
}

export function frontmatterOf(text: string): Frontmatter {
  const lines = text.split(/\r?\n/u);
  if (!OPENING_LINE.test(lines[0] ?? "")) {
    return { fields: new Map(), body: text };
  }
  const closing = lines.findIndex(
    (line, index) => index > 0 && CLOSING_LINE.test(line),
  );
  if (closing === -1) {
    return { fields: new Map(), body: text };
  }
  return {
    fields: fieldsOf(lines.slice(1, closing)),
    body: lines.slice(closing + 1).join("\n"),
  };
}
