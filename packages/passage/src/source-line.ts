import { type AnchorUnit, occurrencesOf } from "./quote-anchor.js";

export type SourceLine = {
  line: number;
  columns: readonly [start: number, end: number] | null;
};

type Written = { line: number; column: number };

function writtenIn({
  lines,
  unit,
  exact,
}: {
  lines: readonly string[];
  unit: AnchorUnit;
  exact: string;
}): Written[] {
  const [first, end] = unit.lines;
  const written: Written[] = [];
  for (let line = first; line < end; line += 1) {
    for (const column of occurrencesOf({ text: lines[line] ?? "", exact })) {
      written.push({ line, column });
    }
  }
  return written;
}

export function sourceLineOf({
  lines,
  unit,
  exact,
  start,
}: {
  lines: readonly string[];
  unit: AnchorUnit;
  exact: string;
  start: number;
}): SourceLine {
  const written = writtenIn({ lines, unit, exact });
  const shown = occurrencesOf({ text: unit.text, exact });
  const rank = shown.indexOf(start);
  const chosen =
    written.length === shown.length && rank !== -1 ? written[rank] : written[0];
  if (chosen === undefined) return { line: unit.lines[0] + 1, columns: null };
  return {
    line: chosen.line + 1,
    columns: [chosen.column, chosen.column + exact.length],
  };
}
