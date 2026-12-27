import type { ScriptDiff, ScriptDiffLine } from "@repo/sdk";

import { VirtualList } from "~/components/virtual-list";

type LineChange = ScriptDiffLine["change"] | "hunk";

type ScriptLine = {
  key: string;
  text: string;
  change: LineChange | null;
  gutter: string;
};

type Hunk = { lines: ScriptDiffLine[]; before: number; after: number };

const LINE_HEIGHT = 20;

const HUNK_CONTEXT = 3;

const TAB_SIZE = 8;

const WIDE =
  /[\u1100-\u115f\u2e80-\ua4cf\uac00-\ud7a3\uf900-\ufaff\ufe30-\ufe6f\uff00-\uff60]|\p{Extended_Pictographic}/u;

const MARKERS = {
  same: " ",
  added: "+",
  removed: "-",
  hunk: "",
} as const satisfies Record<LineChange, string>;

type DiffLook = {
  row: string;
  backdrop: string | null;
  gutter: string;
  marker: string;
  text: string;
};

const DIFF_LOOKS = {
  same: {
    row: "flex h-full w-max min-w-(--line-width) font-mono text-command whitespace-pre",
    backdrop: null,
    gutter: "relative px-3 text-detail-muted tabular-nums",
    marker: "flex size-3.5 shrink-0 items-center",
    text: "flex items-center text-code-foreground",
  },
  added: {
    row: "flex h-full w-max min-w-(--line-width) bg-diff-added font-mono text-command whitespace-pre",
    backdrop: "absolute inset-0 bg-diff-added",
    gutter: "relative px-3 text-detail text-diff-added-foreground tabular-nums",
    marker: "flex size-3.5 shrink-0 items-center text-diff-added-foreground",
    text: "flex items-center text-code-foreground",
  },
  removed: {
    row: "flex h-full w-max min-w-(--line-width) bg-diff-removed font-mono text-command whitespace-pre",
    backdrop: "absolute inset-0 bg-diff-removed",
    gutter:
      "relative px-3 text-detail text-diff-removed-foreground tabular-nums",
    marker: "flex size-3.5 shrink-0 items-center text-diff-removed-foreground",
    text: "flex items-center text-code-foreground",
  },
  hunk: {
    row: "flex h-full w-max min-w-(--line-width) font-mono text-command whitespace-pre",
    backdrop: null,
    gutter: "relative px-3 text-detail-muted tabular-nums",
    marker: "hidden",
    text: "flex items-center text-muted-foreground",
  },
} as const satisfies Record<LineChange, DiffLook>;

function linesOf(content: string): ScriptLine[] {
  const texts = content.split("\n");
  if (texts.at(-1) === "") {
    texts.pop();
  }
  return texts.map((text, index) => ({
    key: String(index),
    text,
    change: null,
    gutter: "",
  }));
}

function rangeOf(start: number, count: number): string {
  return `${String(count === 0 ? start : start + 1)},${String(count)}`;
}

function headerOf({ lines, before, after }: Hunk): string {
  const old = lines.filter((line) => line.before !== null).length;
  const next = lines.filter((line) => line.after !== null).length;
  return `@@ -${rangeOf(before, old)} +${rangeOf(after, next)} @@`;
}

function runsOf(lines: readonly ScriptDiffLine[]): ScriptDiffLine[][] {
  const runs: ScriptDiffLine[][] = [];
  let before = 0;
  let after = 0;
  for (const line of lines) {
    const run = runs.at(-1);
    const isAfterHole =
      line.change === "same" &&
      line.before !== before + 1 &&
      line.after !== after + 1;
    if (run === undefined || isAfterHole) runs.push([line]);
    else run.push(line);
    before = line.before ?? before;
    after = line.after ?? after;
  }
  return runs;
}

function startOf(
  run: readonly ScriptDiffLine[],
  side: "before" | "after",
): number {
  const first = run.find((line) => line[side] !== null)?.[side] ?? 1;
  return first - 1;
}

function hunksOf(lines: readonly ScriptDiffLine[]): Hunk[] {
  return runsOf(lines).flatMap((run) => hunksOfRun(run));
}

function hunksOfRun(lines: readonly ScriptDiffLine[]): Hunk[] {
  const near = lines.map((line) => line.change !== "same");
  lines.forEach((line, index) => {
    if (line.change !== "same") {
      near.fill(
        true,
        Math.max(0, index - HUNK_CONTEXT),
        index + HUNK_CONTEXT + 1,
      );
    }
  });
  const hunks: Hunk[] = [];
  let before = startOf(lines, "before");
  let after = startOf(lines, "after");
  let open: Hunk | null = null;
  lines.forEach((line, index) => {
    if (near[index] !== true) {
      open = null;
    } else if (open === null) {
      open = { lines: [line], before, after };
      hunks.push(open);
    } else {
      open.lines.push(line);
    }
    before = line.before ?? before;
    after = line.after ?? after;
  });
  return hunks;
}

function diffLinesOf(diff: ScriptDiff, hunks: boolean): ScriptLine[] {
  const widest = diff.lines.reduce(
    (most, line) => Math.max(most, line.before ?? 0, line.after ?? 0),
    0,
  );
  const width = Math.max(2, String(widest).length);
  const number = (value: number | null) =>
    (value === null ? "" : String(value)).padStart(width);
  const rowOf = (line: ScriptDiffLine, key: string): ScriptLine => ({
    key,
    text: line.text,
    change: line.change,
    gutter: `${number(line.before)} ${number(line.after)}`,
  });
  if (!hunks) {
    return diff.lines.map((line, index) => rowOf(line, String(index)));
  }
  return hunksOf(diff.lines).flatMap((hunk, at) => [
    { key: String(at), text: headerOf(hunk), change: "hunk", gutter: "" },
    ...hunk.lines.map((line, index) =>
      rowOf(line, `${String(at)}-${String(index)}`),
    ),
  ]);
}

function columnsOf(text: string): number {
  let columns = 0;
  for (const character of text) {
    if (character === "\t") columns += TAB_SIZE - (columns % TAB_SIZE);
    else columns += WIDE.test(character) ? 2 : 1;
  }
  return columns;
}

function lineWidthOf(lines: readonly ScriptLine[]): string {
  const columns = lines.reduce(
    (most, line) => Math.max(most, line.gutter.length + columnsOf(line.text)),
    0,
  );
  return `max(100%, calc(${String(columns)}ch + 3rem))`;
}

function rowKey(line: ScriptLine): string {
  return line.key;
}

function rowHeight(): number {
  return LINE_HEIGHT;
}

function renderLine(line: ScriptLine) {
  return (
    <div className="flex h-full items-center px-3 font-mono text-command whitespace-pre text-code-foreground">
      {line.text === "" ? " " : line.text}
    </div>
  );
}

function renderDiffLine(line: ScriptLine) {
  const change = line.change ?? "same";
  const look = DIFF_LOOKS[change];
  return (
    <div data-change={change} className={look.row}>
      <span className="sticky left-0 flex shrink-0 items-center bg-code">
        {look.backdrop !== null && (
          <span aria-hidden="true" className={look.backdrop} />
        )}
        <span className={look.gutter}>{line.gutter}</span>
      </span>
      <span className={look.text}>
        <span className={look.marker}>{MARKERS[change]}</span>
        {line.text === "" ? " " : line.text}
      </span>
    </div>
  );
}

export function ScriptLines({
  label,
  content,
  diff = null,
  hunks = false,
}: {
  label: string;
  content: string;
  diff?: ScriptDiff | null;
  hunks?: boolean;
}) {
  if (diff === null) {
    return (
      <VirtualList
        role="region"
        aria-label={label}
        tabIndex={0}
        className="min-h-0 overflow-auto py-2.5"
        rows={linesOf(content)}
        rowKey={rowKey}
        rowHeight={rowHeight}
        keepMounted={[]}
        keepVisible={null}
        renderRow={renderLine}
      />
    );
  }
  const lines = diffLinesOf(diff, hunks);
  return (
    <VirtualList
      role="region"
      aria-label={`Changes to ${label}`}
      tabIndex={0}
      className="min-h-0 overflow-auto py-1.5"
      style={{ "--line-width": lineWidthOf(lines) }}
      rows={lines}
      rowKey={rowKey}
      rowHeight={rowHeight}
      keepMounted={[]}
      keepVisible={null}
      renderRow={renderDiffLine}
    />
  );
}
