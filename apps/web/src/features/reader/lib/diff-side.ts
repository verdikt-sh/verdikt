import type { ScriptDiff } from "@repo/sdk";

import { formatCounted, type Noun } from "~/lib/format";

const LINE: Noun = { one: "line", other: "lines" };

export function diffSideOf(
  diff: ScriptDiff,
  kept: "added" | "removed",
): ScriptDiff {
  return {
    ...diff,
    lines: diff.lines.filter(
      (line) => line.change === "same" || line.change === kept,
    ),
  };
}

export function differsOf({ added, removed }: ScriptDiff): string {
  const count = added + removed;
  return count === 0 ? "same lines" : `${formatCounted(count, LINE)} · differs`;
}
