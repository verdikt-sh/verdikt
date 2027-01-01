import {
  defaultRangeExtractor,
  useVirtualizer,
  type VirtualItem,
  type Virtualizer,
} from "@tanstack/react-virtual";
import {
  useEffect,
  useImperativeHandle,
  useLayoutEffect,
  useRef,
  useState,
} from "react";

import { useListEnds } from "~/hooks/use-list-ends";
import { cn } from "~/lib/cn";
import { USER_SCROLL_INPUTS } from "~/lib/user-scroll-inputs";

type VirtualListProps<Row> = React.ComponentPropsWithoutRef<"div"> & {
  rows: readonly Row[];
  rowKey: (row: Row) => string;
  rowHeight: (row: Row) => number;
  keepMounted: readonly string[];
  keepVisible: string | null;
  renderRow: (row: Row) => React.ReactNode;
  scrollParent?: HTMLElement | null;
  measured?: boolean;
  gap?: number;
  overscan?: number;
  openAt?: number;
};

export type VirtualWindow = {
  scrollOffset: number;
  byUser: boolean;
  atEnd: boolean;
  totalSize: number;
  items: readonly { index: number; start: number; size: number }[];
  startOfKey: (key: string) => number;
};

export type ListPosition = {
  offset: number;
  measured: readonly VirtualItem[];
};

export type MeasuredVirtualListHandle = {
  scrollToKey: (key: string, options: { align: "start" | "center" }) => void;
  scrollToTop: () => void;
  startOfKey: (key: string) => number;
  firstIndex: () => number;
  scrollElement: () => HTMLElement | null;
  position: () => ListPosition;
};

type MeasuredVirtualListProps<Row> = React.ComponentPropsWithoutRef<"div"> & {
  rows: readonly Row[];
  rowKey: (row: Row) => string;
  estimateHeight: (row: Row) => number;
  renderRow: (row: Row, index: number) => React.ReactNode;
  overscan?: number;
  paddingStart?: number;
  paddingEnd?: number;
  openAt?: ListPosition | null;
  handle?: React.Ref<MeasuredVirtualListHandle>;
  onWindowChange?: (window: VirtualWindow) => void;
};

const OVERSCAN = 8;

type UserInput = "idle" | "armed" | "scrolling";

type ItemKey = (index: number) => string | number;

type RowKeys = {
  itemKey: ItemKey;
  indexOfKey: (key: string) => number;
  byHeight: WeakMap<object, ItemKey>;
};

const keysOfRows = new WeakMap<readonly unknown[], WeakMap<object, RowKeys>>();

function offsetIn(list: HTMLElement, parent: HTMLElement): number {
  return (
    list.getBoundingClientRect().top -
    parent.getBoundingClientRect().top +
    parent.scrollTop
  );
}

function holdersOf(list: HTMLElement, parent: HTMLElement): HTMLElement[] {
  const holders: HTMLElement[] = [];
  for (
    let element: HTMLElement | null = list;
    element !== null && element !== parent;
    element = element.parentElement
  ) {
    holders.push(element);
  }
  return holders;
}

function placeRows(
  list: HTMLElement | null,
  virtualizer: Virtualizer<HTMLDivElement, Element>,
): void {
  const inner = list?.firstElementChild;
  if (!(inner instanceof HTMLElement)) return;
  const starts = new Map(
    virtualizer.getVirtualItems().map((item) => [item.index, item.start]),
  );
  for (const row of inner.children) {
    if (!(row instanceof HTMLElement) || row.dataset.index === undefined) {
      continue;
    }
    const start = starts.get(Number(row.dataset.index));
    const top = `${String(start)}px`;
    if (
      start !== undefined &&
      row.style.getPropertyValue("--row-top") !== top
    ) {
      row.style.setProperty("--row-top", top);
    }
  }
}

function rowKeysOf<Row>(
  rows: readonly Row[],
  rowKey: (row: Row) => string,
): RowKeys {
  const byRowKey = keysOfRows.get(rows) ?? new WeakMap<object, RowKeys>();
  keysOfRows.set(rows, byRowKey);
  const known = byRowKey.get(rowKey);
  if (known !== undefined) return known;
  let indexes: ReadonlyMap<string, number> | null = null;
  const rowKeys: RowKeys = {
    itemKey: (index) => {
      const row = rows[index];
      return row === undefined ? index : rowKey(row);
    },
    indexOfKey: (key) => {
      indexes ??= new Map(rows.map((row, index) => [rowKey(row), index]));
      return indexes.get(key) ?? -1;
    },
    byHeight: new WeakMap(),
  };
  byRowKey.set(rowKey, rowKeys);
  return rowKeys;
}

function itemKeyFor({ itemKey, byHeight }: RowKeys, rowHeight: object) {
  const known = byHeight.get(rowHeight);
  if (known !== undefined) return known;
  const key: ItemKey = (index) => itemKey(index);
  byHeight.set(rowHeight, key);
  return key;
}

function startOfKeyIn<Row>(
  virtualizer: Virtualizer<HTMLDivElement, Element>,
  list: {
    rows: readonly Row[];
    rowKey: (row: Row) => string;
    paddingStart: number;
  },
): (key: string) => number {
  const { indexOfKey } = rowKeysOf(list.rows, list.rowKey);
  return (key) =>
    virtualizer.measurementsCache[indexOfKey(key)]?.start ?? list.paddingStart;
}

function heightWithFraction(
  element: Element,
  entry: ResizeObserverEntry | undefined,
): number {
  return (
    entry?.borderBoxSize[0]?.blockSize ??
    (Number.parseFloat(getComputedStyle(element).height) ||
      (element instanceof HTMLElement ? element.offsetHeight : 0))
  );
}

export function VirtualList<Row>({
  rows,
  rowKey,
  rowHeight,
  keepMounted,
  keepVisible,
  renderRow,
  scrollParent,
  measured = false,
  gap = 0,
  overscan = OVERSCAN,
  openAt = 0,
  ...container
}: VirtualListProps<Row>) {
  const scrollRef = useRef<HTMLDivElement>(null);
  const shown = useRef<string | null>(null);
  const [scrollMargin, setScrollMargin] = useState(0);

  useEffect(() => {
    const list = scrollRef.current;
    if (scrollParent === undefined || scrollParent === null || list === null)
      return;
    const observer = new ResizeObserver(() => {
      setScrollMargin(offsetIn(list, scrollParent));
    });
    for (const element of holdersOf(list, scrollParent)) {
      observer.observe(element);
    }
    return () => {
      observer.disconnect();
    };
  }, [scrollParent]);

  const virtualizer = useVirtualizer({
    count: rows.length,
    getScrollElement: () =>
      scrollParent === undefined ? scrollRef.current : scrollParent,
    scrollMargin,
    estimateSize: (index) => {
      const row = rows[index];
      return row === undefined ? 0 : rowHeight(row);
    },
    getItemKey: itemKeyFor(rowKeysOf(rows, rowKey), rowHeight),
    measureElement: heightWithFraction,
    gap,
    overscan,
    initialOffset: openAt,
    rangeExtractor: (range) => {
      const indexes = new Set(defaultRangeExtractor(range));
      if (keepMounted.length > 0) {
        const kept = new Set(keepMounted);
        rows.forEach((row, index) => {
          if (kept.has(rowKey(row))) indexes.add(index);
        });
      }
      return [...indexes].toSorted((a, b) => a - b);
    },
  });

  useListEnds({
    list: scrollRef,
    scrollParent,
    measured,
    height: virtualizer.getTotalSize(),
    rows,
  });

  useEffect(() => {
    if (keepVisible === shown.current) return;
    shown.current = keepVisible;
    if (keepVisible === null) return;
    const index = rows.findIndex((row) => rowKey(row) === keepVisible);
    if (index !== -1) virtualizer.scrollToIndex(index, { align: "auto" });
  }, [keepVisible, rows, rowKey, virtualizer]);

  return (
    <div {...container} ref={scrollRef}>
      <div
        className="relative h-(--list-height)"
        style={{ "--list-height": `${virtualizer.getTotalSize()}px` }}
      >
        {virtualizer.getVirtualItems().map((item) => {
          const row = rows[item.index];
          return row === undefined ? null : (
            <div
              key={item.key}
              data-index={measured ? item.index : undefined}
              ref={measured ? virtualizer.measureElement : undefined}
              className={cn(
                "absolute inset-x-0 top-(--row-top)",
                !measured && "h-(--row-height)",
              )}
              style={{
                "--row-top": `${item.start - scrollMargin}px`,
                "--row-height": `${item.size}px`,
              }}
            >
              {renderRow(row)}
            </div>
          );
        })}
      </div>
    </div>
  );
}

export function MeasuredVirtualList<Row>({
  rows,
  rowKey,
  estimateHeight,
  renderRow,
  overscan = OVERSCAN,
  paddingStart = 0,
  paddingEnd = 0,
  openAt = null,
  handle,
  onWindowChange,
  ...container
}: MeasuredVirtualListProps<Row>) {
  const scrollRef = useRef<HTMLDivElement>(null);
  const input = useRef<UserInput>("idle");
  const mounted = useRef(new Set<HTMLElement>());
  const placeQueued = useRef(false);

  const virtualizer = useVirtualizer({
    count: rows.length,
    getScrollElement: () => scrollRef.current,
    estimateSize: (index) => {
      const row = rows[index];
      return row === undefined ? 0 : estimateHeight(row);
    },
    getItemKey: rowKeysOf(rows, rowKey).itemKey,
    overscan,
    paddingStart,
    paddingEnd,
    initialOffset: openAt?.offset ?? 0,
    initialMeasurementsCache: [...(openAt?.measured ?? [])],
    onChange: (instance, sync) => {
      if (!sync && !placeQueued.current) {
        placeQueued.current = true;
        queueMicrotask(() => {
          placeQueued.current = false;
          placeRows(scrollRef.current, instance);
        });
      }
      const byUser =
        input.current === "scrolling" ||
        (input.current === "armed" && instance.isScrolling);
      if (byUser) input.current = instance.isScrolling ? "scrolling" : "idle";
      onWindowChange?.({
        scrollOffset: instance.scrollOffset ?? 0,
        byUser,
        atEnd:
          (instance.scrollOffset ?? 0) + (instance.scrollRect?.height ?? 0) >=
          instance.getTotalSize() - 1,
        totalSize: instance.getTotalSize(),
        items: instance
          .getVirtualItems()
          .map(({ index, start, size }) => ({ index, start, size })),
        startOfKey: startOfKeyIn(instance, { rows, rowKey, paddingStart }),
      });
    },
  });

  useImperativeHandle(
    handle,
    () => ({
      scrollToKey: (key, { align }) => {
        const index = rowKeysOf(rows, rowKey).indexOfKey(key);
        if (index === -1) return;
        input.current = "idle";
        virtualizer.scrollToIndex(index, { align });
      },
      scrollToTop: () => {
        input.current = "idle";
        virtualizer.scrollToOffset(0);
      },
      startOfKey: startOfKeyIn(virtualizer, { rows, rowKey, paddingStart }),
      firstIndex: () => {
        const offset = virtualizer.scrollOffset ?? 0;
        return (
          virtualizer.getVirtualItems().find((item) => item.end > offset)
            ?.index ?? 0
        );
      },
      scrollElement: () => scrollRef.current,
      position: () => ({
        offset: virtualizer.scrollOffset ?? 0,
        measured: virtualizer.takeSnapshot(),
      }),
    }),
    [virtualizer, paddingStart, rows, rowKey],
  );

  const [measureRow] = useState(() => (row: HTMLDivElement | null) => {
    if (row === null) {
      virtualizer.measureElement(null);
      return;
    }
    mounted.current.add(row);
  });

  useLayoutEffect(() => {
    const added = [...mounted.current];
    mounted.current.clear();
    for (const row of added) virtualizer.measureElement(row);
    placeRows(scrollRef.current, virtualizer);
  });

  useEffect(() => {
    const list = scrollRef.current;
    if (list === null) return;
    const arm = () => {
      if (input.current === "idle") input.current = "armed";
    };
    for (const type of USER_SCROLL_INPUTS) {
      list.addEventListener(type, arm, { capture: true, passive: true });
    }
    return () => {
      for (const type of USER_SCROLL_INPUTS) {
        list.removeEventListener(type, arm, { capture: true });
      }
    };
  }, []);

  return (
    <div {...container} ref={scrollRef}>
      <div
        className="relative h-(--list-height)"
        style={{ "--list-height": `${virtualizer.getTotalSize()}px` }}
      >
        {virtualizer.getVirtualItems().map((item) => {
          const row = rows[item.index];
          return row === undefined ? null : (
            <div
              key={item.key}
              data-index={item.index}
              ref={measureRow}
              className="absolute inset-x-0 top-(--row-top)"
              style={{ "--row-top": `${item.start}px` }}
            >
              {renderRow(row, item.index)}
            </div>
          );
        })}
      </div>
    </div>
  );
}
