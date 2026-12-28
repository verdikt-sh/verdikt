import type { Placement } from "@repo/passage/resolve";

import {
  unitRootsOf,
  unitTextOf,
} from "~/features/reader/lib/anchor/unit-roots";
import {
  boundsOf,
  type VisibleText,
} from "~/features/reader/lib/anchor/visible-text";

export type AnchorMark = { id: string; placement: Placement; exact: string };

export type AnchorRange = { id: string; range: StaticRange };

export const COMMENT_HIGHLIGHT = "reader-comment";

export const ACTIVE_COMMENT_HIGHLIGHT = "reader-comment-active";

export const DRAFT_MARK = "\u0000draft";

function rangeOf(
  mark: AnchorMark,
  unitText: (unit: number) => VisibleText | null,
): StaticRange | null {
  const { unit, start, end } = mark.placement;
  const visible = unitText(unit);
  if (visible === null || visible.text.slice(start, end) !== mark.exact) {
    return null;
  }
  const bounds = boundsOf(visible.segments, { start, length: end - start });
  if (bounds === null) return null;
  return new StaticRange({
    startContainer: bounds.start.node,
    startOffset: bounds.start.offset,
    endContainer: bounds.end.node,
    endOffset: bounds.end.offset,
  });
}

export function anchorRanges({
  element,
  marks,
}: {
  element: Element;
  marks: readonly AnchorMark[];
}): AnchorRange[] {
  if (marks.length === 0) return [];
  const roots = unitRootsOf(element);
  const texts = new Map<number, VisibleText | null>();
  const unitText = (unit: number): VisibleText | null => {
    const known = texts.get(unit);
    if (known !== undefined) return known;
    const root = roots[unit];
    const visible = root === undefined ? null : unitTextOf(root);
    texts.set(unit, visible);
    return visible;
  };
  return marks.flatMap((mark) => {
    const range = rangeOf(mark, unitText);
    return range === null ? [] : [{ id: mark.id, range }];
  });
}
