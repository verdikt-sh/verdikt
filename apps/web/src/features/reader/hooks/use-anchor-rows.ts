import type { AnchorUnit } from "@repo/passage/quote-anchor";
import { useEffect, useEffectEvent, useLayoutEffect, useRef } from "react";

import type { MeasuredVirtualListHandle } from "~/components/virtual-list";
import { captureAnchor } from "~/features/reader/lib/anchor/capture";
import { threadsAt } from "~/features/reader/lib/anchor/hit";
import { toggledOf } from "~/features/reader/lib/anchor/line-marks";
import {
  ACTIVE_COMMENT_HIGHLIGHT,
  type AnchorMark,
  type AnchorRange,
  anchorRanges,
  COMMENT_HIGHLIGHT,
  DRAFT_MARK,
} from "~/features/reader/lib/anchor/paint";
import {
  type HighlightRegistry,
  pageHighlights,
} from "~/features/reader/lib/find/paint";
import type { AnchorCapture } from "~/lib/comment-anchor";

type AnchorRows = {
  root: HTMLElement | null;
  handle: React.RefObject<MeasuredVirtualListHandle | null>;
  marks: readonly AnchorMark[];
  selected: string | null;
  draft: AnchorCapture | null;
  blocks: readonly (readonly AnchorUnit[])[];
  onCapture: ((capture: AnchorCapture | null) => void) | null;
  onSelect: ((threadId: string | null) => void) | null;
};

function byBlock(marks: readonly AnchorMark[]): Map<number, AnchorMark[]> {
  const grouped = new Map<number, AnchorMark[]>();
  for (const mark of marks) {
    const own = grouped.get(mark.placement.block) ?? [];
    own.push(mark);
    grouped.set(mark.placement.block, own);
  }
  return grouped;
}

function show({
  highlights,
  name,
  ranges,
}: {
  highlights: HighlightRegistry;
  name: string;
  ranges: readonly AnchorRange[];
}): void {
  if (ranges.length === 0) highlights.clear(name);
  else
    highlights.set(
      name,
      ranges.map(({ range }) => range),
    );
}

function inCommentHost(target: EventTarget | null): boolean {
  const element = target instanceof Text ? target.parentElement : target;
  return (
    element instanceof Element &&
    element.closest("[data-comment-host]") !== null
  );
}

function clearAll(highlights: HighlightRegistry | null): void {
  highlights?.clear(COMMENT_HIGHLIGHT);
  highlights?.clear(ACTIVE_COMMENT_HIGHLIGHT);
}

export function useAnchorRows({
  root,
  handle,
  marks,
  selected,
  draft,
  blocks,
  onCapture,
  onSelect,
}: AnchorRows): void {
  const registry = useRef<HighlightRegistry | null>(null);
  const owners = useRef<ReadonlyMap<AbstractRange, string>>(new Map());
  const captured = useRef(false);

  const container = useEffectEvent(
    () => handle.current?.scrollElement() ?? null,
  );

  const highlights = useEffectEvent(() => {
    if (registry.current === null) registry.current = pageHighlights();
    return registry.current;
  });

  const paint = useEffectEvent((active: string | null) => {
    const page = highlights();
    const list = container();
    if (page === null || list === null) return;
    const grouped = byBlock(
      draft === null
        ? marks
        : [
            ...marks,
            {
              id: DRAFT_MARK,
              placement: draft.placement,
              exact: draft.anchor.exact,
            },
          ],
    );
    const painted = [
      ...list.querySelectorAll<HTMLElement>("[data-block]"),
    ].flatMap((element) => {
      const own = grouped.get(Number(element.dataset.block));
      return own === undefined ? [] : anchorRanges({ element, marks: own });
    });
    owners.current = new Map(
      painted.flatMap(({ id, range }) =>
        id === DRAFT_MARK ? [] : [[range, id]],
      ),
    );
    show({
      highlights: page,
      name: COMMENT_HIGHLIGHT,
      ranges: painted.filter(({ id }) => id !== active),
    });
    show({
      highlights: page,
      name: ACTIVE_COMMENT_HIGHLIGHT,
      ranges: painted.filter(({ id }) => id === active),
    });
  });

  useLayoutEffect(() => {
    if (marks.length === 0 && draft === null) {
      owners.current = new Map();
      clearAll(registry.current);
      return;
    }
    if (root === null) return;
    const active = draft === null ? selected : DRAFT_MARK;
    paint(active);
    const list = container();
    let frame = 0;
    const observer = new MutationObserver((mutations) => {
      if (frame !== 0) return;
      if (mutations.every(({ target }) => inCommentHost(target))) return;
      frame = requestAnimationFrame(() => {
        frame = 0;
        paint(active);
      });
    });
    if (list !== null) {
      observer.observe(list, {
        childList: true,
        subtree: true,
        characterData: true,
      });
    }
    return () => {
      observer.disconnect();
      cancelAnimationFrame(frame);
      clearAll(registry.current);
    };
  }, [marks, selected, draft, root]);

  const ownersAt = useEffectEvent((event: MouseEvent) =>
    threadsAt({
      point: { x: event.clientX, y: event.clientY },
      owners: owners.current,
    }),
  );

  const pick = useEffectEvent((event: MouseEvent) => {
    if (onSelect === null) return;
    if (document.getSelection()?.isCollapsed === false) return;
    if (inCommentHost(event.target)) return;
    const ids = ownersAt(event);
    if (ids.length > 0) onSelect(toggledOf({ ids, selected }));
  });

  const selectable = onSelect !== null;

  useEffect(() => {
    const list = container();
    if (!selectable || root === null || list === null) return;
    let frame = 0;
    const hover = (event: PointerEvent) => {
      if (frame !== 0) return;
      frame = requestAnimationFrame(() => {
        frame = 0;
        list.toggleAttribute("data-comment-hover", ownersAt(event).length > 0);
      });
    };
    const click = (event: MouseEvent) => {
      pick(event);
    };
    list.addEventListener("click", click);
    list.addEventListener("pointermove", hover);
    return () => {
      list.removeEventListener("click", click);
      list.removeEventListener("pointermove", hover);
      cancelAnimationFrame(frame);
      list.removeAttribute("data-comment-hover");
    };
  }, [selectable, root]);

  const captureOf = useEffectEvent((): AnchorCapture | null => {
    const selection = document.getSelection();
    const list = container();
    if (
      selection === null ||
      selection.rangeCount === 0 ||
      selection.isCollapsed ||
      list === null
    ) {
      return null;
    }
    const range = selection.getRangeAt(0);
    const start =
      range.startContainer instanceof Element
        ? range.startContainer
        : range.startContainer.parentElement;
    if (
      !list.contains(range.startContainer) ||
      (start?.closest("[data-comment-host]") ?? null) !== null
    ) {
      return null;
    }
    return captureAnchor({ range, blocks });
  });

  const capture = useEffectEvent(() => {
    if (onCapture === null) return;
    const next = captureOf();
    if (next === null && !captured.current) return;
    captured.current = next !== null;
    onCapture(next);
  });

  const listening = onCapture !== null;

  useEffect(() => {
    if (!listening) return;
    let frame = 0;
    const read = () => {
      if (frame !== 0) return;
      frame = requestAnimationFrame(() => {
        frame = 0;
        capture();
      });
    };
    document.addEventListener("selectionchange", read);
    return () => {
      document.removeEventListener("selectionchange", read);
      cancelAnimationFrame(frame);
    };
  }, [listening]);
}
