import type { DocumentView } from "~/lib/document-view";

const GRID_COLUMN_MIN = 260;
const GRID_MAX_COLUMNS = 3;
const GRID_CARD_HEIGHT = 170;
const LIST_LINE_HEIGHT = 55.7;
const LIST_RULE = 1;

export const GRID_GAP = 12;
export const GRID_ROW_HEIGHT = GRID_CARD_HEIGHT + GRID_GAP;
export const LIST_ROW_HEIGHT = LIST_LINE_HEIGHT + LIST_RULE;
export const GRID_OVERSCAN = 2;
export const LIST_OVERSCAN = 5;

export type DocumentLayoutRow<Shown> = {
  key: string;
  documents: readonly { document: Shown; position: number }[];
};

type DocumentLayout<Shown> = {
  view: DocumentView;
  columns: number;
  pathOf: (document: Shown) => string;
};

export function columnsFor(width: number): number {
  const fit = Math.floor((width + GRID_GAP) / (GRID_COLUMN_MIN + GRID_GAP));
  return Math.min(GRID_MAX_COLUMNS, Math.max(1, fit));
}

export function toDocumentRows<Shown>(
  documents: readonly Shown[],
  layout: DocumentLayout<Shown>,
): DocumentLayoutRow<Shown>[] {
  const perRow = layout.view === "list" ? 1 : Math.max(1, layout.columns);
  const rows: DocumentLayoutRow<Shown>[] = [];
  for (let start = 0; start < documents.length; start += perRow) {
    const inRow = documents
      .slice(start, start + perRow)
      .map((document, index) => ({ document, position: start + index + 1 }));
    const [first] = inRow;
    const key =
      first === undefined ? String(start) : layout.pathOf(first.document);
    rows.push({
      key: `${layout.view}:${key}`,
      documents: inRow,
    });
  }
  return rows;
}
