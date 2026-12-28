export type LineSpan = readonly [start: number, end: number];

export type DiffLine = {
  kind: "hunk" | "added" | "removed" | "context";
  before: number | null;
  after: number | null;
  text: string;
};

export type Diff = { lines: DiffLine[]; added: number; removed: number };

const HUNK = /^@@ -(\d+)(?:,\d+)? \+(\d+)(?:,\d+)? @@/;

const META = /^(?:(?:---|\+\+\+) \S|\\)/;

export function diffLines(code: string): Diff {
  const diff: Diff = { lines: [], added: 0, removed: 0 };
  let before = 1;
  let after = 1;
  for (const text of code.split("\n")) {
    const hunk = HUNK.exec(text);
    if (hunk !== null) {
      before = Number(hunk[1]);
      after = Number(hunk[2]);
      diff.lines.push({ kind: "hunk", before: null, after: null, text });
    } else if (META.test(text)) {
      diff.lines.push({ kind: "hunk", before: null, after: null, text });
    } else if (text.startsWith("+") || text.startsWith("~")) {
      diff.added += 1;
      diff.lines.push({ kind: "added", before: null, after, text });
      after += 1;
    } else if (text.startsWith("-")) {
      diff.removed += 1;
      diff.lines.push({ kind: "removed", before, after: null, text });
      before += 1;
    } else {
      diff.lines.push({ kind: "context", before, after, text });
      before += 1;
      after += 1;
    }
  }
  return diff;
}

export function isHunk({ text }: DiffLine): boolean {
  return HUNK.test(text);
}
