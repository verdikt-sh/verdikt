import {
  defaultRangeExtractor,
  useVirtualizer,
  type Virtualizer,
} from "@tanstack/react-virtual";
import { Fragment, useLayoutEffect, useRef, useState } from "react";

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

export type VirtualTableRowProps = {
  ref: (row: HTMLTableRowElement | null) => void;
  "data-index": number;
};

type VirtualTableRowsProps<Row> = {
  rows: readonly Row[];
  rowKey: (row: Row) => string;
  rowHeight: number;
  keepMounted: string | null;
  scrollParent: HTMLElement;
  renderRow: (row: Row, place: VirtualTableRowProps) => React.ReactNode;
};

type Axis = "left" | "top";

const COLUMN_OVERSCAN = 1;

const ROW_OVERSCAN = 4;

const TABLE_ROW_OVERSCAN = 10;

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

function useOffsetIn<Held extends HTMLElement>(
  parent: HTMLElement,
  axis: Axis,
): [React.RefObject<Held | null>, number] {
  const ref = useRef<Held>(null);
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
  const [ref, scrollMargin] = useOffsetIn<HTMLDivElement>(scrollParent, "left");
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
  const [ref, scrollMargin] = useOffsetIn<HTMLDivElement>(scrollParent, "top");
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

export function VirtualTableRows<Row>({
  rows,
  rowKey,
  rowHeight,
  keepMounted,
  scrollParent,
  renderRow,
}: VirtualTableRowsProps<Row>) {
  const [start, scrollMargin] = useOffsetIn<HTMLTableRowElement>(
    scrollParent,
    "top",
  );
  const mounted = useRef(new Set<HTMLElement>());
  const virtualizer = useVirtualizer({
    count: rows.length,
    getScrollElement: () => scrollParent,
    initialOffset: () => scrollParent.scrollTop,
    scrollMargin,
    estimateSize: () => rowHeight,
    overscan: TABLE_ROW_OVERSCAN,
    getItemKey: (index) => {
      const row = rows[index];
      return row === undefined ? index : rowKey(row);
    },
    rangeExtractor: (range) => {
      const shown = defaultRangeExtractor(range);
      const kept =
        keepMounted === null
          ? -1
          : rows.findIndex((row) => rowKey(row) === keepMounted);
      return kept === -1 || shown.includes(kept)
        ? shown
        : [...shown, kept].toSorted((one, other) => one - other);
    },
  });

  const [measureRow] = useState(() => (row: HTMLTableRowElement | null) => {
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

  const items = virtualizer.getVirtualItems();
  const end = items.at(-1)?.end ?? scrollMargin;
  return (
    <>
      <tr ref={start} aria-hidden="true" />
      {items.map((item, at) => {
        const row = rows[item.index];
        return row === undefined ? null : (
          <Fragment key={item.key}>
            <TableSpace
              height={item.start - (items[at - 1]?.end ?? scrollMargin)}
            />
            {renderRow(row, { ref: measureRow, "data-index": item.index })}
          </Fragment>
        );
      })}
      <TableSpace height={virtualizer.getTotalSize() + scrollMargin - end} />
    </>
  );
}

function TableSpace({ height }: { height: number }) {
  return height <= 0 ? null : (
    <tr
      aria-hidden="true"
      className="h-(--row-height)"
      style={{ "--row-height": `${height}px` }}
    />
  );
}
