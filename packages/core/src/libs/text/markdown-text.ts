import { onOneLine } from "@repo/core/libs/text/short-text";

const CODE_BLOCK = "[code]";
const BULLET = "•";

const FENCE = /^(?<indent>\s*)(?<marks>`{3,}|~{3,})(?<rest>[\s\S]*)$/u;
const DEEPEST_CLOSING_INDENT = 3;
const TAB_WIDTH = 4;
const QUOTE_MARKS = /^\s{0,3}(?:>\s?)+/u;
const HEADING_MARKS = /^\s{0,3}#{1,6}(?:\s+|$)/u;
const LIST_MARKER = /^\s*(?:[-*+]|\d{1,9}[.)])\s+/u;
const LIST_MARKERS = /^(?:\s*(?:[-*+]|\d{1,9}[.)])\s+)+/u;
const BACKTICKS = /`+/gu;
const CODE_EDGE = "\uFFFF";
const KEPT_CODE = /\uFFFF(\d+)\uFFFF/gu;
const INLINE_RULES: readonly (readonly [RegExp, string])[] = [
  [/!\[([^[\]]*)\]\([^()]*(?:\([^()]*\)[^()]*)*\)/gu, "$1"],
  [/\[([^[\]]+)\]\([^()]*(?:\([^()]*\)[^()]*)*\)/gu, "$1"],
  [/<((?:https?|mailto):[^<>\s]+)>/gu, "$1"],
  [/\*\*(?=[^\s*]|\*(?!\*))([^*]*(?:\*(?!\*)[^*]*)*)(?<=\S)\*\*/gu, "$1"],
  [
    /(?<![\p{L}\p{N}])__(?=[^\s_]|_(?!_))([^_]*(?:_(?!_)[^_]*)*)(?<=\S)__(?![\p{L}\p{N}])/gu,
    "$1",
  ],
  [/(?<![\w*])\*(?=[^\s*])([^*]+)(?<=[^\s*])\*(?![\w*])/gu, "$1"],
  [/(?<![\w_])_(?=[^\s_])([^_]+)(?<=[^\s_])_(?![\w_])/gu, "$1"],
  [/~~(?=[^\s~]|~(?!~))([^~]*(?:~(?!~)[^~]*)*)(?<=\S)~~/gu, "$1"],
];

interface OpenFence {
  marks: string;
  indent: number;
  itemWidth: number;
  isQuoted: boolean;
}

function closingRuns(runs: readonly RegExpExecArray[]): (number | null)[] {
  const nextOfLength = new Map<number, number>();
  return runs
    .map((_run, index) => runs.length - 1 - index)
    .map((index) => {
      const length = runs[index]?.[0].length ?? 0;
      const closing = nextOfLength.get(length) ?? null;
      nextOfLength.set(length, index);
      return closing;
    })
    .toReversed();
}

function withCodeApart(text: string): { text: string; codes: string[] } {
  const runs = [...text.matchAll(BACKTICKS)];
  const closings = closingRuns(runs);
  const codes: string[] = [];
  let kept = "";
  let end = 0;
  for (const [index, run] of runs.entries()) {
    const closing = runs[closings[index] ?? -1];
    if (run.index < end || closing === undefined) {
      continue;
    }
    kept += `${text.slice(end, run.index)}${CODE_EDGE}${String(codes.length)}${CODE_EDGE}`;
    codes.push(text.slice(run.index + run[0].length, closing.index));
    end = closing.index + closing[0].length;
  }
  return { text: `${kept}${text.slice(end)}`, codes };
}

function inlinePlain(markdown: string): string {
  const { text, codes } = withCodeApart(markdown.replaceAll(CODE_EDGE, ""));
  return INLINE_RULES.reduce(
    (plain, [rule, kept]) => plain.replaceAll(rule, kept),
    text,
  ).replaceAll(KEPT_CODE, (_all, code: string) => codes[Number(code)] ?? "");
}

function linePlain(line: string): string {
  const unquoted = line.replace(QUOTE_MARKS, "").replace(HEADING_MARKS, "");
  const item = LIST_MARKER.exec(unquoted);
  return item === null
    ? inlinePlain(unquoted)
    : `${BULLET} ${inlinePlain(unquoted.slice(item[0].length))}`;
}

function widthOf(text: string): number {
  let width = 0;
  for (const character of text) {
    width += character === "\t" ? TAB_WIDTH - (width % TAB_WIDTH) : 1;
  }
  return width;
}

function fenceOpenedBy(line: string): OpenFence | null {
  const content = line.replace(QUOTE_MARKS, "");
  const markers = LIST_MARKERS.exec(content)?.[0] ?? "";
  const {
    indent = "",
    marks = "",
    rest = "",
  } = FENCE.exec(content.slice(markers.length))?.groups ?? {};
  return marks === "" || (marks.startsWith("`") && rest.includes("`"))
    ? null
    : {
        marks,
        indent: widthOf(markers + indent),
        itemWidth: widthOf(markers),
        isQuoted: content.length < line.length,
      };
}

function isLeft(fence: OpenFence, line: string): boolean {
  const start = line.search(/\S/u);
  if (fence.isQuoted) {
    return !QUOTE_MARKS.test(line);
  }
  return start !== -1 && widthOf(line.slice(0, start)) < fence.itemWidth;
}

function isClosed(fence: OpenFence, line: string): boolean {
  const content = fence.isQuoted ? line.replace(QUOTE_MARKS, "") : line;
  const {
    indent = "",
    marks = "",
    rest = "",
  } = FENCE.exec(content)?.groups ?? {};
  return (
    marks.startsWith(fence.marks) &&
    rest.trim() === "" &&
    widthOf(indent) <= fence.indent + DEEPEST_CLOSING_INDENT
  );
}

function shownBy(line: string, fence: OpenFence | null): string {
  if (fence === null) {
    return onOneLine(linePlain(line));
  }
  return fence.itemWidth === 0 ? CODE_BLOCK : `${BULLET} ${CODE_BLOCK}`;
}

export function plainTextOf(markdown: string, limit: number): string {
  let plain = "";
  let fence: OpenFence | null = null;
  for (const line of markdown.split(/\r?\n/u)) {
    if (plain.length > limit) {
      break;
    }
    if (fence !== null && !isLeft(fence, line)) {
      fence = isClosed(fence, line) ? null : fence;
      continue;
    }
    fence = fenceOpenedBy(line);
    const shown = line.trim() === "" ? "" : shownBy(line, fence);
    plain += plain === "" || shown === "" ? shown : ` ${shown}`;
  }
  return plain;
}
