export type TableShape = { wide: boolean; beforeAfter: boolean };

const WIDE_COLUMNS = 6;

export function tableShape(headers: readonly string[]): TableShape {
  const names = headers.map((header) => header.trim().toLowerCase());
  return {
    wide: names.length >= WIDE_COLUMNS,
    beforeAfter: names.at(-2) === "before" && names.at(-1) === "after",
  };
}
