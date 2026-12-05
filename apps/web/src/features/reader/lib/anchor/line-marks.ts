import type { ReaderComments } from "~/features/reader/lib/anchor/reader-comments";

export type SourceMark = {
  id: string;
  line: number;
  columns: readonly [number, number] | null;
  exact: string;
};

export type SourceComments = Pick<
  ReaderComments,
  | "selected"
  | "unread"
  | "outdated"
  | "onSelect"
  | "onHost"
  | "onEnd"
  | "selectedOutdated"
> & { marks: readonly SourceMark[] };

type Point = { node: Text; offset: number };

const LINE = "data-line";

export const MARKED_LINES = `[${LINE}]`;

export function lineAttribute(line: number | null): Record<string, number> {
  return line === null ? {} : { [LINE]: line };
}

export function lineNumberOf(text: Element): number {
  return Number(text.getAttribute(LINE));
}

export function marksByLine(
  marks: readonly SourceMark[],
): ReadonlyMap<number, readonly string[]> {
  const grouped = new Map<number, string[]>();
  for (const { id, line } of marks) {
    const ids = grouped.get(line);
    if (ids === undefined) grouped.set(line, [id]);
    else ids.push(id);
  }
  return grouped;
}

export function toggledOf({
  ids,
  selected,
}: {
  ids: readonly string[];
  selected: string | null;
}): string | null {
  if (selected !== null && ids.includes(selected)) return null;
  return ids[0] ?? null;
}

function pointAt({
  text,
  column,
  end,
}: {
  text: HTMLElement;
  column: number;
  end: boolean;
}): Point | null {
  const walker = document.createTreeWalker(text, NodeFilter.SHOW_TEXT);
  let at = 0;
  for (let node = walker.nextNode(); node !== null; node = walker.nextNode()) {
    if (!(node instanceof Text)) continue;
    const length = node.data.length;
    if (end ? column <= at + length : column < at + length) {
      return { node, offset: column - at };
    }
    at += length;
  }
  return null;
}

export function rangeOfColumns({
  text,
  columns: [start, end],
  exact,
}: {
  text: HTMLElement;
  columns: readonly [number, number];
  exact: string;
}): StaticRange | null {
  if (text.textContent.slice(start, end) !== exact || start >= end) return null;
  const from = pointAt({ text, column: start, end: false });
  const to = pointAt({ text, column: end, end: true });
  if (from === null || to === null) return null;
  return new StaticRange({
    startContainer: from.node,
    startOffset: from.offset,
    endContainer: to.node,
    endOffset: to.offset,
  });
}
