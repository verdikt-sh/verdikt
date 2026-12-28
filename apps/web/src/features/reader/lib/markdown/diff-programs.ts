import { type DiffLine, isHunk } from "@repo/passage/diff-lines";

import type { DiffSide } from "~/features/reader/lib/engine/engine-protocol";
import type { LineRange } from "~/features/reader/lib/line-range";

type DiffRow = { side: DiffSide; line: number };

export type DiffPrograms = {
  before: string;
  after: string;
  rows: readonly (DiffRow | null)[];
};

export function openingLine(lines: readonly DiffLine[]): LineRange | null {
  if (!lines.some((line) => isHunk(line))) return null;
  const first = lines.find(
    (line) => line.kind === "added" || line.kind === "context",
  );
  const after = first?.after ?? null;
  return after === null ? null : { from: after, to: after };
}

export function diffPrograms(lines: readonly DiffLine[]): DiffPrograms {
  const before: string[] = [];
  const after: string[] = [];
  const rows = lines.map((line): DiffRow | null => {
    const code = line.text.slice(1);
    if (line.kind === "hunk") return null;
    if (line.kind === "removed") {
      before.push(code);
      return { side: "before", line: before.length - 1 };
    }
    if (line.kind === "context") before.push(code);
    after.push(code);
    return { side: "after", line: after.length - 1 };
  });
  return { before: before.join("\n"), after: after.join("\n"), rows };
}
