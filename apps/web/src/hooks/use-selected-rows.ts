import { useEffect, useEffectEvent, useState } from "react";

type Rows<Row> = {
  rows: readonly Row[];
  rowKey: (row: Row) => string;
};

type Ends = { first: string; last: string };

const NONE: readonly string[] = [];

function rangeIn(list: HTMLElement): Range | null {
  const selection = document.getSelection();
  if (
    selection === null ||
    selection.isCollapsed ||
    selection.rangeCount === 0
  ) {
    return null;
  }
  const range = selection.getRangeAt(0);
  return range.intersectsNode(list) ? range : null;
}

function selectedIndexes(
  range: Range,
  { list, count }: { list: HTMLElement; count: number },
): { first: number; last: number } | null {
  const shown = [...list.querySelectorAll<HTMLElement>("[data-index]")]
    .filter((row) => range.intersectsNode(row))
    .map((row) => Number(row.dataset.index));
  const fromAbove = range.comparePoint(list, 0) === 0;
  const toBelow = range.comparePoint(list, list.childNodes.length) === 0;
  const first = fromAbove ? 0 : shown[0];
  const last = toBelow ? count - 1 : shown.at(-1);
  return first === undefined || last === undefined ? null : { first, last };
}

export function useSelectedRows<Row>(
  list: HTMLElement | null,
  { rows, rowKey }: Rows<Row>,
): readonly string[] {
  const [ends, setEnds] = useState<Ends | null>(null);

  const read = useEffectEvent(() => {
    const range = list === null ? null : rangeIn(list);
    const indexes =
      list === null || range === null
        ? null
        : selectedIndexes(range, { list, count: rows.length });
    const first = indexes === null ? undefined : rows[indexes.first];
    const last = indexes === null ? undefined : rows[indexes.last];
    const next =
      first === undefined || last === undefined
        ? null
        : { first: rowKey(first), last: rowKey(last) };
    setEnds((before) =>
      before?.first === next?.first && before?.last === next?.last
        ? before
        : next,
    );
  });

  useEffect(() => {
    if (list === null) return undefined;
    const onChange = (): void => {
      read();
    };
    document.addEventListener("selectionchange", onChange);
    return () => {
      document.removeEventListener("selectionchange", onChange);
    };
  }, [list]);

  if (ends === null) return NONE;
  const keys = rows.map(rowKey);
  const last = keys.indexOf(ends.last);
  return last === -1
    ? NONE
    : keys.slice(Math.max(0, keys.indexOf(ends.first)), last + 1);
}
