import {
  type Document,
  isMap,
  isScalar,
  LineCounter,
  parseDocument,
} from "yaml";

export interface YamlRead {
  kind: "read";
  value: unknown;
  lineOf(path: readonly string[]): number;
}

export interface YamlRefused {
  kind: "refused";
  cause: string;
  line: number;
}

const POSITION_AT_END = / at line \d+, column \d+:?$/u;
const TOO_MANY_ALIASES = "it holds too many aliases";

function lineAt(lines: LineCounter, offset: number): number {
  return Math.max(1, lines.linePos(offset).line);
}

function lineOfKey(
  document: Document,
  { lines, path }: { lines: LineCounter; path: readonly string[] },
): number {
  let line = 1;
  let node: unknown = document.contents;
  for (const key of path) {
    if (!isMap(node)) {
      return line;
    }
    const pair = node.items.find(
      (item) => isScalar(item.key) && String(item.key.value) === key,
    );
    if (pair === undefined) {
      return line;
    }
    const start = isScalar(pair.key) ? (pair.key.range?.[0] ?? null) : null;
    line = start === null ? line : lineAt(lines, start);
    node = pair.value;
  }
  return line;
}

export function readYaml(text: string): YamlRead | YamlRefused {
  const lines = new LineCounter();
  const document = parseDocument(text, { lineCounter: lines });
  const [error] = document.errors;
  if (error !== undefined) {
    const [cause = ""] = error.message.split("\n");
    return {
      kind: "refused",
      cause: cause.replace(POSITION_AT_END, ""),
      line: lineAt(lines, Math.min(error.pos[0], text.trimEnd().length)),
    };
  }
  try {
    const value: unknown = document.toJS();
    return {
      kind: "read",
      value,
      lineOf: (path) => lineOfKey(document, { lines, path }),
    };
  } catch {
    return {
      kind: "refused",
      cause: TOO_MANY_ALIASES,
      line: lineAt(lines, text.length - text.trimStart().length),
    };
  }
}
