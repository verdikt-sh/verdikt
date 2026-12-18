import type { ScriptDiff, ScriptDiffLine } from "@repo/sdk";

import { VirtualList } from "~/components/virtual-list";

type ScriptLine = {
  key: string;
  text: string;
  change: ScriptDiffLine["change"] | null;
  gutter: string;
};

const LINE_HEIGHT = 20;

const MARKERS = {
  same: " ",
  added: "+",
  removed: "-",
} as const satisfies Record<ScriptDiffLine["change"], string>;

type DiffLook = {
  row: string;
  backdrop: string | null;
  gutter: string;
  marker: string;
};

const DIFF_LOOKS = {
  same: {
    row: "flex h-full font-mono text-command whitespace-pre",
    backdrop: null,
    gutter: "relative px-3 text-detail-muted tabular-nums",
    marker: "flex size-3.5 shrink-0 items-center",
  },
  added: {
    row: "flex h-full bg-diff-added font-mono text-command whitespace-pre",
    backdrop: "absolute inset-0 bg-diff-added",
    gutter: "relative px-3 text-detail text-diff-added-foreground tabular-nums",
    marker: "flex size-3.5 shrink-0 items-center text-diff-added-foreground",
  },
  removed: {
    row: "flex h-full bg-diff-removed font-mono text-command whitespace-pre",
    backdrop: "absolute inset-0 bg-diff-removed",
    gutter:
      "relative px-3 text-detail text-diff-removed-foreground tabular-nums",
    marker: "flex size-3.5 shrink-0 items-center text-diff-removed-foreground",
  },
} as const satisfies Record<ScriptDiffLine["change"], DiffLook>;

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

function diffLinesOf(diff: ScriptDiff): ScriptLine[] {
  const widest = diff.lines.reduce(
    (most, line) => Math.max(most, line.before ?? 0, line.after ?? 0),
    0,
  );
  const width = Math.max(2, String(widest).length);
  const number = (value: number | null) =>
    (value === null ? "" : String(value)).padStart(width);
  return diff.lines.map((line, index) => ({
    key: String(index),
    text: line.text,
    change: line.change,
    gutter: `${number(line.before)} ${number(line.after)}`,
  }));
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
      <span className="flex items-center text-code-foreground">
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
}: {
  label: string;
  content: string;
  diff?: ScriptDiff | null;
}) {
  return diff === null ? (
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
  ) : (
    <VirtualList
      role="region"
      aria-label={`Changes to ${label}`}
      tabIndex={0}
      className="min-h-0 overflow-auto py-1.5"
      rows={diffLinesOf(diff)}
      rowKey={rowKey}
      rowHeight={rowHeight}
      keepMounted={[]}
      keepVisible={null}
      renderRow={renderDiffLine}
    />
  );
}
