import { useVirtualizer, type Virtualizer } from "@tanstack/react-virtual";
import { useLayoutEffect, useRef, useState } from "react";

type VirtualColumnsProps<T> = {
  columns: readonly T[];
  columnKey: (column: T) => string;
  width: number;
  gap: number;
  scrollParent: HTMLElement;
  "aria-label": string;
  renderColumn: (column: T) => React.ReactNode;
};

type VirtualColumnListProps = {
  ids: readonly string[];
  estimate: (id: string) => number;
  gap: number;
  scrollParent: HTMLElement;
  "aria-label": string;
  renderRow: (id: string) => React.ReactNode;
};

type Axis = "left" | "top";

const COLUMN_OVERSCAN = 1;

const ROW_OVERSCAN = 4;

function offsetIn(
  element: HTMLElement,
  { parent, axis }: { parent: HTMLElement; axis: Axis },
): number {
  const scrolled = axis === "left" ? parent.scrollLeft : parent.scrollTop;
  return (
    element.getBoundingClientRect()[axis] -
    parent.getBoundingClientRect()[axis] +
    scrolled
  );
}

function holdersOf(element: HTMLElement, parent: HTMLElement): HTMLElement[] {
  const holders: HTMLElement[] = [];
  for (
    let holder: HTMLElement | null = element;
    holder !== null && holder !== parent;
    holder = holder.parentElement
  ) {
    holders.push(holder);
  }
  return holders;
}

function useOffsetIn(
  parent: HTMLElement,
  axis: Axis,
): [React.RefObject<HTMLDivElement | null>, number] {
  const ref = useRef<HTMLDivElement>(null);
  const [offset, setOffset] = useState(0);
  useLayoutEffect(() => {
    const element = ref.current;
    if (element === null) return;
    const measure = () => {
      setOffset(offsetIn(element, { parent, axis }));
    };
    measure();
    const observer = new ResizeObserver(measure);
    for (const holder of holdersOf(element, parent)) observer.observe(holder);
    return () => {
      observer.disconnect();
    };
  }, [parent, axis]);
  return [ref, offset];
}

function keepSharedScroll(virtualizer: Virtualizer<HTMLElement, Element>) {
  virtualizer.shouldAdjustScrollPositionOnItemSizeChange = () => false;
}

export function VirtualColumns<T>({
  columns,
  columnKey,
  width,
  gap,
  scrollParent,
  "aria-label": label,
  renderColumn,
}: VirtualColumnsProps<T>) {
  const [ref, scrollMargin] = useOffsetIn(scrollParent, "left");
  const virtualizer = useVirtualizer({
    horizontal: true,
    count: columns.length,
    getScrollElement: () => scrollParent,
    initialOffset: () => scrollParent.scrollLeft,
    scrollMargin,
    estimateSize: () => width,
    gap,
    overscan: COLUMN_OVERSCAN,
    getItemKey: (index) => {
      const column = columns[index];
      return column === undefined ? index : columnKey(column);
    },
  });
  const items = virtualizer.getVirtualItems();
  const before = (items[0]?.start ?? scrollMargin) - scrollMargin;
  return (
    <div
      ref={ref}
      role="group"
      aria-label={label}
      className="flex w-(--columns-width) items-start gap-(--grid-gap) ps-(--columns-before)"
      style={{
        "--columns-width": `${virtualizer.getTotalSize()}px`,
        "--columns-before": `${before}px`,
        "--grid-gap": `${gap}px`,
      }}
    >
      {items.map((item) => {
        const column = columns[item.index];
        return column === undefined ? null : (
          <div
            key={item.key}
            className="w-(--column-width) shrink-0"
            style={{ "--column-width": `${width}px` }}
          >
            {renderColumn(column)}
          </div>
        );
      })}
    </div>
  );
}

export function VirtualColumnList({
  ids,
  estimate,
  gap,
  scrollParent,
  "aria-label": label,
  renderRow,
}: VirtualColumnListProps) {
  const [ref, scrollMargin] = useOffsetIn(scrollParent, "top");
  const mounted = useRef(new Set<HTMLElement>());
  const virtualizer = useVirtualizer({
    count: ids.length,
    getScrollElement: () => scrollParent,
    initialOffset: () => scrollParent.scrollTop,
    scrollMargin,
    estimateSize: (index) => {
      const id = ids[index];
      return id === undefined ? 0 : estimate(id);
    },
    gap,
    overscan: ROW_OVERSCAN,
    getItemKey: (index) => ids[index] ?? index,
  });

  const [measureRow] = useState(() => (row: HTMLDivElement | null) => {
    if (row === null) {
      virtualizer.measureElement(null);
      return;
    }
    mounted.current.add(row);
  });

  useLayoutEffect(() => {
    keepSharedScroll(virtualizer);
    const added = [...mounted.current];
    mounted.current.clear();
    for (const row of added) virtualizer.measureElement(row);
  });

  return (
    <div
      ref={ref}
      role="list"
      aria-label={label}
      className="relative h-(--list-height)"
      style={{ "--list-height": `${virtualizer.getTotalSize()}px` }}
    >
      {virtualizer.getVirtualItems().map((item) => {
        const id = ids[item.index];
        return id === undefined ? null : (
          <div
            key={item.key}
            role="listitem"
            data-index={item.index}
            ref={measureRow}
            className="absolute inset-x-0 top-(--row-top)"
            style={{ "--row-top": `${item.start - scrollMargin}px` }}
          >
            {renderRow(id)}
          </div>
        );
      })}
    </div>
  );
}
