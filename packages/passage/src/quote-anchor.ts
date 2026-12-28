import type { CommentAnchor, CommentAnchorUnit } from "@repo/sdk";

export const ANCHOR_CONTEXT_LENGTH = 32;

export const ANCHOR_EXACT_MAX_LENGTH = 1_048_576;

export type UnitKind = CommentAnchorUnit;

export type QuoteAnchor = CommentAnchor;

export type AnchorUnit = {
  kind: UnitKind;
  text: string;
  lines: readonly [start: number, end: number];
};

export function occurrencesOf({
  text,
  exact,
}: {
  text: string;
  exact: string;
}): number[] {
  const starts: number[] = [];
  if (exact === "") return starts;
  for (
    let start = text.indexOf(exact);
    start !== -1;
    start = text.indexOf(exact, start + 1)
  ) {
    starts.push(start);
  }
  return starts;
}

function isHigh(code: number): boolean {
  return code >= 0xd8_00 && code <= 0xdb_ff;
}

function isLow(code: number): boolean {
  return code >= 0xdc_00 && code <= 0xdf_ff;
}

export function splitsPair(text: string, index: number): boolean {
  return (
    index > 0 &&
    index < text.length &&
    isHigh(text.charCodeAt(index - 1)) &&
    isLow(text.charCodeAt(index))
  );
}

export function contextOf({
  text,
  start,
  end,
}: {
  text: string;
  start: number;
  end: number;
}): { prefix: string; suffix: string } {
  let from = Math.max(0, start - ANCHOR_CONTEXT_LENGTH);
  if (splitsPair(text, from)) from += 1;
  let to = Math.min(text.length, end + ANCHOR_CONTEXT_LENGTH);
  if (splitsPair(text, to)) to -= 1;
  return { prefix: text.slice(from, start), suffix: text.slice(end, to) };
}
