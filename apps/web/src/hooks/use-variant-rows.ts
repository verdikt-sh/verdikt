import type { Budget } from "@repo/sdk";
import { useState } from "react";

import {
  addedRows,
  toggledRows,
  type VariantCells,
  variantColumnsOf,
  type VariantRow,
  withTypedRow,
} from "~/lib/run-again";

type VariantRowsOptions = {
  start: () => VariantRow[];
  budget: Budget | null;
  onChange?: (rows: VariantRow[]) => void;
};

export function useVariantRows({
  start,
  budget,
  onChange,
}: VariantRowsOptions) {
  const [rows, setRows] = useState(start);
  const [typed, setTyped] = useState<VariantCells | null>(null);
  const columns = variantColumnsOf(rows);
  const changed = (next: VariantRow[], cells: VariantCells | null): void => {
    setRows(next);
    setTyped(cells);
    onChange?.(withTypedRow(next, { columns, cells, budget }));
  };
  return {
    launched: withTypedRow(rows, { columns, cells: typed, budget }),
    table: {
      columns,
      rows,
      typed,
      onToggle: (at: number) => {
        changed(toggledRows(rows, at), typed);
      },
      onType: (cells: VariantCells) => {
        changed(rows, cells);
      },
      onAdd: (cells: VariantCells) => {
        changed(addedRows(rows, { columns, cells, budget }), null);
      },
    },
  };
}
