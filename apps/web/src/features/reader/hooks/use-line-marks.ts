import { useEffectEvent, useLayoutEffect, useRef } from "react";

import type { MeasuredVirtualListHandle } from "~/components/virtual-list";
import { threadsAt } from "~/features/reader/lib/anchor/hit";
import {
  lineNumberOf,
  MARKED_LINES,
  rangeOfColumns,
  type SourceComments,
  type SourceMark,
  toggledOf,
} from "~/features/reader/lib/anchor/line-marks";
import {
  ACTIVE_COMMENT_HIGHLIGHT,
  type AnchorRange,
  COMMENT_HIGHLIGHT,
} from "~/features/reader/lib/anchor/paint";
import {
  type HighlightRegistry,
  pageHighlights,
} from "~/features/reader/lib/find/paint";

type LineMarks = {
  handle: React.RefObject<MeasuredVirtualListHandle | null>;
  comments: SourceComments | null;
};

type QuotedMark = SourceMark & { columns: readonly [number, number] };

type Painted = { ranges: readonly AnchorRange[]; active: string | null };

type Attached = {
  list: HTMLElement | null;
  keys: readonly unknown[];
  detach: () => void;
};

const NO_MARKS: readonly SourceMark[] = [];
const COMMENT_HOST = "[data-comment-host]";

function quotedByLine(marks: readonly SourceMark[]): Map<number, QuotedMark[]> {
  const grouped = new Map<number, QuotedMark[]>();
  for (const mark of marks) {
    const { columns } = mark;
    if (columns === null) continue;
    const quoted = grouped.get(mark.line);
    if (quoted === undefined) grouped.set(mark.line, [{ ...mark, columns }]);
    else quoted.push({ ...mark, columns });
  }
  return grouped;
}

function painted({
  list,
  marks,
}: {
  list: HTMLElement;
  marks: readonly SourceMark[];
}): AnchorRange[] {
  const byLine = quotedByLine(marks);
  return [...list.querySelectorAll<HTMLElement>(MARKED_LINES)].flatMap((text) =>
    (byLine.get(lineNumberOf(text)) ?? []).flatMap(({ id, columns, exact }) => {
      const range = rangeOfColumns({ text, columns, exact });
      return range === null ? [] : [{ id, range }];
    }),
  );
}

function sameRange(
  { id, range }: AnchorRange,
  other: AnchorRange | undefined,
): boolean {
  return (
    other?.id === id &&
    other.range.startContainer === range.startContainer &&
    other.range.startOffset === range.startOffset &&
    other.range.endContainer === range.endContainer &&
    other.range.endOffset === range.endOffset
  );
}

function samePaint(next: Painted, last: Painted | null): boolean {
  return (
    last !== null &&
    last.active === next.active &&
    last.ranges.length === next.ranges.length &&
    next.ranges.every((range, index) => sameRange(range, last.ranges[index]))
  );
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

function clearAll(highlights: HighlightRegistry | null): void {
  highlights?.clear(COMMENT_HIGHLIGHT);
  highlights?.clear(ACTIVE_COMMENT_HIGHLIGHT);
}

function holdsLines(node: Node): boolean {
  return (
    node instanceof Element &&
    node.closest(COMMENT_HOST) === null &&
    (node.matches(MARKED_LINES) || node.querySelector(MARKED_LINES) !== null)
  );
}

function touchesLines(mutation: MutationRecord): boolean {
  const { target } = mutation;
  const element = target instanceof Element ? target : target.parentElement;
  if (element === null) return false;
  if (element.closest(COMMENT_HOST) !== null) return false;
  if (element.closest(MARKED_LINES) !== null) return true;
  return [...mutation.addedNodes, ...mutation.removedNodes].some(holdsLines);
}

function sameKeys(keys: readonly unknown[], last: readonly unknown[]): boolean {
  return (
    keys.length === last.length &&
    keys.every((key, index) => Object.is(key, last[index]))
  );
}

function reattach({
  attached,
  list,
  keys,
  attach,
}: {
  attached: React.RefObject<Attached | null>;
  list: HTMLElement | null;
  keys: readonly unknown[];
  attach: (list: HTMLElement) => () => void;
}): void {
  const last = attached.current;
  if (last?.list === list && sameKeys(keys, last.keys)) return;
  last?.detach();
  attached.current = {
    list,
    keys,
    detach: list === null ? () => undefined : attach(list),
  };
}

function detach(attached: React.RefObject<Attached | null>): void {
  attached.current?.detach();
  attached.current = null;
}

export function useLineMarks({ handle, comments }: LineMarks): void {
  const registry = useRef<HighlightRegistry | null>(null);
  const owners = useRef<ReadonlyMap<AbstractRange, string>>(new Map());
  const shown = useRef<Painted | null>(null);
  const painter = useRef<Attached | null>(null);
  const listeners = useRef<Attached | null>(null);
  const marks = comments?.marks ?? NO_MARKS;
  const selected = comments?.selected ?? null;
  const listening = comments !== null;

  const container = useEffectEvent(
    () => handle.current?.scrollElement() ?? null,
  );

  const highlights = useEffectEvent(() => {
    if (registry.current === null) registry.current = pageHighlights();
    return registry.current;
  });

  const forget = useEffectEvent(() => {
    owners.current = new Map();
    shown.current = null;
    clearAll(registry.current);
  });

  const paint = useEffectEvent((list: HTMLElement) => {
    const page = highlights();
    if (page === null) return;
    const next = { ranges: painted({ list, marks }), active: selected };
    if (samePaint(next, shown.current)) return;
    shown.current = next;
    owners.current = new Map(next.ranges.map(({ id, range }) => [range, id]));
    show({
      highlights: page,
      name: COMMENT_HIGHLIGHT,
      ranges: next.ranges.filter(({ id }) => id !== selected),
    });
    show({
      highlights: page,
      name: ACTIVE_COMMENT_HIGHLIGHT,
      ranges: next.ranges.filter(({ id }) => id === selected),
    });
  });

  const observe = useEffectEvent((list: HTMLElement) => {
    if (marks.length === 0) return forget;
    paint(list);
    let frame = 0;
    const observer = new MutationObserver((mutations) => {
      if (frame !== 0 || !mutations.some(touchesLines)) return;
      frame = requestAnimationFrame(() => {
        frame = 0;
        paint(list);
      });
    });
    observer.observe(list, {
      childList: true,
      subtree: true,
      characterData: true,
    });
    return () => {
      observer.disconnect();
      cancelAnimationFrame(frame);
      forget();
    };
  });

  const ownersAt = useEffectEvent((event: MouseEvent) =>
    threadsAt({
      point: { x: event.clientX, y: event.clientY },
      owners: owners.current,
    }),
  );

  const pick = useEffectEvent((event: MouseEvent) => {
    if (comments === null) return;
    if (document.getSelection()?.isCollapsed === false) return;
    const ids = ownersAt(event);
    if (ids.length > 0) comments.onSelect(toggledOf({ ids, selected }));
  });

  const close = useEffectEvent((event: KeyboardEvent) => {
    if (comments === null || selected === null) return;
    event.preventDefault();
    event.stopPropagation();
    comments.onSelect(null);
  });

  const listen = useEffectEvent((list: HTMLElement) => {
    if (!listening) return () => undefined;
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
    const key = (event: KeyboardEvent) => {
      if (event.key === "Escape") close(event);
    };
    list.addEventListener("click", click);
    list.addEventListener("pointermove", hover);
    list.addEventListener("keydown", key);
    return () => {
      list.removeEventListener("click", click);
      list.removeEventListener("pointermove", hover);
      list.removeEventListener("keydown", key);
      cancelAnimationFrame(frame);
      list.removeAttribute("data-comment-hover");
    };
  });

  useLayoutEffect(() => {
    const list = container();
    reattach({
      attached: painter,
      list,
      keys: [marks, selected],
      attach: (element) => observe(element),
    });
    reattach({
      attached: listeners,
      list,
      keys: [listening],
      attach: (element) => listen(element),
    });
  });

  useLayoutEffect(
    () => () => {
      detach(painter);
      detach(listeners);
    },
    [],
  );
}
