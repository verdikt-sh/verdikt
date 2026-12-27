import { textFold } from "@repo/passage/fold";

type Segment = { node: Text; from: number; start: number; length: number };

export type VisibleText = { text: string; segments: readonly Segment[] };

type Point = { node: Text; offset: number };

export type Bounds = { start: Point; end: Point };

type Scope = {
  root: Element;
  unit: boolean;
  excluded: (element: Element) => boolean;
};

export const SKIPPED =
  "[data-find-skip], [aria-hidden='true'], svg, button, script, style, template, noscript";

const INLINE = new Set([
  "A",
  "ABBR",
  "B",
  "BDI",
  "BDO",
  "CITE",
  "CODE",
  "DEL",
  "EM",
  "I",
  "INS",
  "KBD",
  "LABEL",
  "MARK",
  "Q",
  "S",
  "SMALL",
  "SPAN",
  "STRONG",
  "SUB",
  "SUP",
  "TIME",
  "U",
]);

function nothingExcluded(): boolean {
  return false;
}

function collect({ root, unit, excluded }: Scope): VisibleText {
  const segments: Segment[] = [];
  let at = 0;
  const fold = textFold<Point>({
    unit,
    emit: (character, source) => {
      const last = segments.at(-1);
      if (source === null) {
        at += character.length;
        return;
      }
      if (
        last?.node === source.node &&
        last.from + last.length === source.offset &&
        last.start + last.length === at
      ) {
        last.length += 1;
      } else {
        segments.push({
          node: source.node,
          from: source.offset,
          start: at,
          length: 1,
        });
      }
      at += character.length;
    },
  });

  const visit = (element: Element, kept: boolean) => {
    for (const child of element.childNodes) {
      if (child instanceof Text) {
        const data = child.data;
        for (let offset = 0; offset < data.length; offset += 1) {
          fold.push(data.charAt(offset), {
            source: { node: child, offset },
            kept,
          });
        }
      } else if (child instanceof Element && !child.matches(SKIPPED)) {
        const block = !INLINE.has(child.tagName);
        if (block) fold.split();
        if (!excluded(child)) visit(child, kept || child.tagName === "PRE");
        if (block) fold.split();
      }
    }
  };

  visit(root, unit && root.tagName === "PRE");
  return { text: fold.text(), segments };
}

export function textOf(root: Element): VisibleText {
  return collect({ root, unit: false, excluded: nothingExcluded });
}

export function scopedTextOf({
  root,
  excluded,
}: {
  root: Element;
  excluded: (element: Element) => boolean;
}): VisibleText {
  return collect({ root, unit: true, excluded });
}

function pointAt(segments: readonly Segment[], index: number): Point | null {
  let low = 0;
  let high = segments.length - 1;
  while (low <= high) {
    const middle = (low + high) >> 1;
    const segment = segments[middle];
    if (segment === undefined) return null;
    if (index < segment.start) high = middle - 1;
    else if (index >= segment.start + segment.length) low = middle + 1;
    else
      return {
        node: segment.node,
        offset: segment.from + index - segment.start,
      };
  }
  return null;
}

export function offsetAt({
  segments,
  node,
  offset,
}: {
  segments: readonly Segment[];
  node: Node;
  offset: number;
}): number | null {
  if (segments.length === 0) return null;
  const point = (node.ownerDocument ?? document).createRange();
  point.setStart(node, offset);
  let low = 0;
  let high = segments.length;
  while (low < high) {
    const middle = (low + high) >> 1;
    const segment = segments[middle];
    if (segment === undefined) return null;
    if (point.comparePoint(segment.node, segment.from + segment.length) <= 0) {
      low = middle + 1;
    } else {
      high = middle;
    }
  }
  const segment = segments[low];
  if (
    segment?.node === node &&
    point.comparePoint(segment.node, segment.from) < 0
  ) {
    return segment.start + offset - segment.from;
  }
  const before = segments[low - 1];
  return before === undefined ? 0 : before.start + before.length;
}

export function boundsOf(
  segments: readonly Segment[],
  span: { start: number; length: number },
): Bounds | null {
  const first = pointAt(segments, span.start);
  const last = pointAt(segments, span.start + span.length - 1);
  if (first === null || last === null) return null;
  return { start: first, end: { node: last.node, offset: last.offset + 1 } };
}
