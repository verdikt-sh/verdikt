import {
  type ColumnWay,
  fitted,
  tableMarks,
} from "@repo/host/command/command-layout";

const LINE_BREAKERS = /[\r\n\t\u2028\u2029]+/gu;
const TAB = 9;
const LINE_FEED = 10;
const FIRST_PRINTABLE = 32;
const DELETE = 127;
const LAST_CONTROL = 159;
const NEVER_SHOWN =
  /[\u061C\u200E\u200F\u202A-\u202E\u2066-\u2069\uFDD0-\uFDEF]/u;
const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;
const WEEK = 7 * DAY;
const DAY_LETTERS = 10;
const INSTANT = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?Z$/u;
const ROWS_SHOWN = 50;
const GAP = "  ";
const TITLE_SHOWN = 60;
const SAFE_IN_A_SHELL = /^[\w./:@%+=-]+$/u;

export type Cell = string | number | boolean | null;

export interface ColumnOptions {
  readonly whole?: boolean;
  readonly spare?: boolean;
}

export interface Column<Row> extends ColumnOptions {
  readonly head: string;
  readonly cell: (row: Row) => Cell;
}

function isPrinted(letter: string): boolean {
  const code = letter.codePointAt(0) ?? 0;
  if (code === TAB || code === LINE_FEED) {
    return true;
  }
  return (
    code >= FIRST_PRINTABLE &&
    (code < DELETE || code > LAST_CONTROL) &&
    !NEVER_SHOWN.test(letter)
  );
}

export function printable(text: string): string {
  return [...text].filter(isPrinted).join("");
}

export function oneLine(text: string): string {
  return printable(text.replaceAll(LINE_BREAKERS, " ")).trim();
}

export function sourceLine(text: string): string {
  return printable(text.replaceAll(LINE_BREAKERS, " ")).trimEnd();
}

export function cut(text: string, length: number = TITLE_SHOWN): string {
  const line = oneLine(text);
  return fitted(line, length);
}

export function quoted(text: string): string {
  return `"${cut(text)}"`;
}

export function shellWord(word: string): string {
  return SAFE_IN_A_SHELL.test(word)
    ? word
    : `'${oneLine(word).replaceAll("'", String.raw`'\''`)}'`;
}

export function age(at: Date, now: Date): string {
  const elapsed = Math.max(0, now.getTime() - at.getTime());
  if (elapsed < MINUTE) {
    return "now";
  }
  if (elapsed < HOUR) {
    return `${String(Math.floor(elapsed / MINUTE))}m ago`;
  }
  if (elapsed < DAY) {
    return `${String(Math.floor(elapsed / HOUR))}h ago`;
  }
  return elapsed < WEEK
    ? `${String(Math.floor(elapsed / DAY))}d ago`
    : at.toISOString().slice(0, DAY_LETTERS);
}

function aged(text: string): string {
  return INSTANT.test(text) ? age(new Date(text), new Date()) : text;
}

function cellText(cell: Cell): string {
  if (cell === null || cell === "") {
    return "-";
  }
  if (typeof cell === "boolean") {
    return cell ? "yes" : "no";
  }
  if (typeof cell === "number") {
    return String(cell);
  }
  return oneLine(aged(cell));
}

function wayOf({ whole = false, spare = false }: ColumnOptions): ColumnWay {
  if (whole) {
    return "whole";
  }
  return spare ? "spare" : "cut";
}

export function table<Row>(
  rows: readonly Row[],
  { columns, none }: { columns: readonly Column<Row>[]; none: string },
): string {
  if (rows.length === 0) {
    return none;
  }
  const lines = [
    columns.map(({ head }) => head.toUpperCase()),
    ...rows
      .slice(0, ROWS_SHOWN)
      .map((row) => columns.map(({ cell }) => cellText(cell(row)))),
  ];
  const left = rows.length - ROWS_SHOWN;
  return [
    tableMarks(lines, columns.map(wayOf)),
    ...(left > 0 ? [`${String(left)} more. Add --json to get them all.`] : []),
  ].join("\n");
}

export function details(entries: readonly (readonly [string, Cell])[]): string {
  const width = Math.max(0, ...entries.map(([name]) => name.length));
  return entries
    .map(([name, value]) => {
      const shown =
        typeof value === "string" && value !== ""
          ? oneLine(aged(value))
          : cellText(value);
      return `${name.padEnd(width)}${GAP}${shown}`;
    })
    .join("\n");
}

function isCell(value: unknown): value is Cell {
  return (
    value === null ||
    typeof value === "string" ||
    typeof value === "number" ||
    typeof value === "boolean"
  );
}

function wordsOf(name: string): string {
  return name
    .replaceAll(/([a-z])([A-Z])/gu, "$1 $2")
    .replaceAll("organisation", "organization")
    .toLowerCase();
}

function entriesOf(value: unknown): [string, unknown][] {
  return typeof value === "object" && value !== null
    ? Object.entries(value)
    : [];
}

function tableOfAny(rows: readonly unknown[], none: string): string {
  if (rows.length === 0) {
    return none;
  }
  if (rows.every(isCell)) {
    return rows.map((row) => cellText(row)).join("\n");
  }
  const names = new Set(
    rows.flatMap((row) =>
      entriesOf(row).flatMap(([name, value]) => (isCell(value) ? [name] : [])),
    ),
  );
  return table(rows, {
    none,
    columns: [...names].map((name) => ({
      head: wordsOf(name),
      cell: (row) => {
        const value: unknown = Reflect.get(Object(row), name);
        return isCell(value) ? value : null;
      },
    })),
  });
}

export function anyText(value: unknown, none = "Nothing."): string {
  if (value === null || value === undefined) {
    return none;
  }
  if (isCell(value)) {
    return printable(String(value));
  }
  if (Array.isArray(value)) {
    return tableOfAny(value, none);
  }
  const entries = entriesOf(value);
  const cells = entries.flatMap(([name, held]): [string, Cell][] =>
    isCell(held) ? [[wordsOf(name), held]] : [],
  );
  const parts = entries.flatMap(([name, held]) => {
    if (isCell(held)) {
      return [];
    }
    return entries.length === 1
      ? [anyText(held, none)]
      : [`${wordsOf(name)}:\n${anyText(held, "-")}`];
  });
  return [...(cells.length > 0 ? [details(cells)] : []), ...parts].join("\n\n");
}
