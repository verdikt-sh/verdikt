import { randomBytes } from "node:crypto";

const SEAL_BYTES = 8;
const FIRST_SEAL_LETTER = 0xfd_e0;
const LOW_BITS = 15;
const SEAL = [...randomBytes(SEAL_BYTES)]
  .flatMap((byte) => [byte >> 4, byte & LOW_BITS])
  .map((bits) => String.fromCodePoint(FIRST_SEAL_LETTER + bits))
  .join("");
const CELL_END = `\uFDD0${SEAL}`;
const WHOLE_CELL_END = `\uFDD1${SEAL}`;
const FOLDED_CELL_END = `\uFDD2${SEAL}`;
const SPARE_CELL_END = `\uFDD4${SEAL}`;
const TABLE_START = `\uFDD3${SEAL}`;
const CELL = new RegExp(`(.*?)([\uFDD4\uFDD2\uFDD1\uFDD0]${SEAL})`, "gsu");
const ROW_END = new RegExp(`[\uFDD4\uFDD2\uFDD1\uFDD0]${SEAL}$`, "u");
const GAP = "  ";
const PADDED_AT_MOST = 60;
const NARROWEST = 8;
const NARROWEST_FOLDED = 24;
const NARROWEST_SPARE = 16;
const READABLE = 24;
const DROPPED = -GAP.length;
const WIDE =
  /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}\u3000-\u303F\uFF01-\uFF60\uFFE0-\uFFE6]/u;
const PICTURE = /\p{Emoji_Presentation}|\uFE0F/u;
const UNSEEN = /^[\p{Mark}\p{Default_Ignorable_Code_Point}]+$/u;
const PLAIN = /^[ -~]*$/u;

export type ColumnWay = "cut" | "whole" | "folded" | "spare";

const END_OF: Readonly<Record<ColumnWay, string>> = {
  cut: CELL_END,
  whole: WHOLE_CELL_END,
  folded: FOLDED_CELL_END,
  spare: SPARE_CELL_END,
};

const LETTERS = new Intl.Segmenter("en", { granularity: "grapheme" });

function lettersOf(text: string): string[] {
  return [...LETTERS.segment(text)].map(({ segment }) => segment);
}

function letterWidth(letter: string): number {
  if (UNSEEN.test(letter)) {
    return 0;
  }
  return WIDE.test(letter) || PICTURE.test(letter) ? 2 : 1;
}

export function shownWidth(text: string): number {
  return PLAIN.test(text)
    ? text.length
    : lettersOf(text).reduce((sum, letter) => sum + letterWidth(letter), 0);
}

export function fitted(text: string, width: number): string {
  if (shownWidth(text) <= width) {
    return text;
  }
  let kept = "";
  let left = width - 1;
  for (const letter of lettersOf(text)) {
    left -= letterWidth(letter);
    if (left < 0) {
      break;
    }
    kept += letter;
  }
  return `${kept.trimEnd()}…`;
}

export function padded(text: string, width: number): string {
  return text + " ".repeat(Math.max(0, width - shownWidth(text)));
}

export function wrapped(text: string, width: number): string[] {
  if (shownWidth(text) <= width) {
    return [text];
  }
  const start = " ".repeat(text.length - text.trimStart().length);
  const next = start === "" ? "" : `${start}${GAP}`;
  const lines: string[] = [];
  let line = "";
  for (const word of text.trimStart().split(" ")) {
    const before = lines.length === 0 ? start : next;
    const longer = line === "" ? `${before}${word}` : `${line} ${word}`;
    if (line !== "" && shownWidth(longer) > width) {
      lines.push(line);
      line = `${next}${word}`;
    } else {
      line = longer;
    }
  }
  return [...lines, line];
}

export function tableMarks(
  rows: readonly (readonly string[])[],
  ways: readonly ColumnWay[] = [],
): string {
  return rows
    .map((row, at) => {
      const cells = row.map(
        (cell, column) => `${cell}${END_OF[ways[column] ?? "cut"]}`,
      );
      return `${at === 0 ? TABLE_START : ""}${cells.join("")}`;
    })
    .join("\n");
}

interface DrawnCell {
  readonly text: string;
  readonly way: ColumnWay;
}

interface DrawnColumn {
  readonly width: number;
  readonly way: ColumnWay;
}

function leastOf({ way, width }: DrawnColumn, cut: number): number {
  if (way === "whole" || width === DROPPED) {
    return width;
  }
  if (way === "spare") {
    return NARROWEST_SPARE;
  }
  return way === "folded" ? NARROWEST_FOLDED : cut;
}

function takenBy(widths: readonly number[]): number {
  return widths.reduce(
    (sum, one) => sum + one,
    GAP.length * (widths.length - 1),
  );
}

function shrunk(columns: readonly DrawnColumn[], width: number): number[] {
  const spared = narrowed(
    columns.map((column) => column.width),
    {
      least: columns.map((column) =>
        column.way === "spare" ? leastOf(column, READABLE) : column.width,
      ),
      width,
    },
  );
  const least = columns.map((column) => leastOf(column, READABLE));
  const readable = narrowed(spared, { least, width });
  if (takenBy(readable) <= width) {
    return readable;
  }
  const spare = columns.findLastIndex(
    (column) => column.way === "spare" && column.width !== DROPPED,
  );
  return spare === -1
    ? narrowed(readable, {
        least: columns.map((column) => leastOf(column, NARROWEST)),
        width,
      })
    : shrunk(
        columns.map((column, at) =>
          at === spare ? { ...column, width: DROPPED } : column,
        ),
        width,
      );
}

function narrowed(
  widths: readonly number[],
  { least, width }: { least: readonly number[]; width: number },
): number[] {
  const kept = [...widths];
  let over = takenBy(kept) - width;
  while (over > 0) {
    const widest = Math.max(
      ...kept.filter((one, at) => one > (least[at] ?? 0)),
      0,
    );
    if (widest === 0) {
      break;
    }
    const at = kept.findIndex(
      (one, column) => one === widest && one > (least[column] ?? 0),
    );
    kept[at] = widest - 1;
    over -= 1;
  }
  return kept;
}

function linesOf({ text, way }: DrawnCell, room: number): readonly string[] {
  return way === "folded" ? wrapped(text, room) : [fitted(text, room)];
}

function drawnRow(
  row: readonly DrawnCell[],
  { widths, width }: { widths: readonly number[]; width: number | null },
): string[] {
  const cells = row.map((cell, at) =>
    width === null ? [cell.text] : linesOf(cell, widths[at] ?? 0),
  );
  const height = Math.max(...cells.map((lines) => lines.length));
  return Array.from({ length: height }, (_, line) =>
    cells
      .map((lines, at) => padded(lines[line] ?? "", widths[at] ?? 0))
      .filter((_cell, at) => widths[at] !== DROPPED)
      .join(GAP)
      .trimEnd(),
  );
}

function drawn(
  rows: readonly (readonly DrawnCell[])[],
  width: number | null,
): string[] {
  const columns = (rows[0] ?? []).map(({ way }, at) => ({
    way,
    width: Math.max(...rows.map((row) => shownWidth(row[at]?.text ?? ""))),
  }));
  const widths =
    width === null
      ? columns.map((column) => Math.min(column.width, PADDED_AT_MOST))
      : shrunk(columns, width);
  return rows.flatMap((row) => drawnRow(row, { widths, width }));
}

function wayOf(end: string | undefined): ColumnWay {
  if (end === WHOLE_CELL_END) {
    return "whole";
  }
  if (end === SPARE_CELL_END) {
    return "spare";
  }
  return end === FOLDED_CELL_END ? "folded" : "cut";
}

function cellsOf(line: string): DrawnCell[] {
  return [...line.replace(TABLE_START, "").matchAll(CELL)].map(
    ([, text = "", end]) => ({ text, way: wayOf(end) }),
  );
}

export function laidOut(text: string, width: number | null): string {
  if (!text.includes(TABLE_START)) {
    return text;
  }
  const lines: string[] = [];
  let rows: DrawnCell[][] = [];
  const flush = (): void => {
    if (rows.length > 0) {
      lines.push(...drawn(rows, width));
      rows = [];
    }
  };
  for (const line of text.split("\n")) {
    const isRow = ROW_END.test(line);
    if (line.startsWith(TABLE_START) || !isRow) {
      flush();
    }
    if (isRow) {
      rows.push(cellsOf(line));
    } else {
      lines.push(line);
    }
  }
  flush();
  return lines.join("\n");
}
