import { useLayoutEffect, useRef } from "react";

import {
  MeasuredVirtualList,
  type MeasuredVirtualListHandle,
} from "~/components/virtual-list";
import { LineLead } from "~/features/reader/components/source/line-lead";
import {
  LineThreads,
  SourceOutdated,
} from "~/features/reader/components/source/line-threads";
import { TokenLine } from "~/features/reader/components/token-line";
import { useFindRows } from "~/features/reader/hooks/use-find-rows";
import { useLineMarks } from "~/features/reader/hooks/use-line-marks";
import { useReadingPosition } from "~/features/reader/hooks/use-reading-position";
import { useTokens } from "~/features/reader/hooks/use-tokens";
import {
  lineAttribute,
  marksByLine,
  type SourceComments,
  toggledOf,
} from "~/features/reader/lib/anchor/line-marks";
import { sourceLines } from "~/features/reader/lib/find/parts";
import { holdsLine, type LineRange } from "~/features/reader/lib/line-range";
import type { ReaderDocument } from "~/features/reader/lib/reader-document";
import { OUTDATED_ROW_KEY } from "~/features/reader/lib/reading/block-key";

type SourceLine = { kind: "line"; number: number; text: string };

type SourceRow =
  | SourceLine
  | { kind: "outdated"; onEnd: SourceComments["onEnd"] };

type LineSlots = {
  gutter: boolean;
  count: number;
  unread: boolean;
  open: boolean;
  onToggle: () => void;
  onHost: (under: HTMLElement | null) => void;
};

type Colouring = {
  tokens: Uint32Array | null;
  highlighted: boolean;
  marked: boolean;
  slots: LineSlots | null;
};

type CodeReaderProps = {
  document: ReaderDocument;
  language: string | null;
  lines: LineRange | null;
  comments?: SourceComments | undefined;
};

const OVERSCAN = 30;
const LINE_HEIGHT = 20;
const CHARACTERS_PER_LINE = 93;
const TOP = 16;
const BOTTOM = 48;
const LINES_ABOVE = 3;
const EMPTY_LINE = "​";
const OUTDATED_HEIGHT = 160;

function linesOf(text: string): SourceLine[] {
  return sourceLines(text).map((line, index) => ({
    kind: "line",
    number: index + 1,
    text: line,
  }));
}

function lineKey(row: SourceRow): string {
  return row.kind === "outdated" ? OUTDATED_ROW_KEY : String(row.number);
}

function lineHeight(row: SourceRow): number {
  if (row.kind === "outdated") return OUTDATED_HEIGHT;
  return (
    Math.max(1, Math.ceil(row.text.length / CHARACTERS_PER_LINE)) * LINE_HEIGHT
  );
}

function slotsOf(
  comments: SourceComments | undefined,
): ((line: number) => LineSlots) | null {
  if (comments === undefined) return null;
  const { marks, selected, unread, onSelect, onHost } = comments;
  const byLine = marksByLine(marks);
  const openLine = marks.find((mark) => mark.id === selected)?.line ?? null;
  return (line) => {
    const ids = byLine.get(line) ?? [];
    return {
      gutter: marks.length > 0,
      count: ids.length,
      unread: ids.some((id) => unread.has(id)),
      open: line === openLine,
      onToggle: () => {
        onSelect(toggledOf({ ids, selected }));
      },
      onHost,
    };
  };
}

function renderLine(
  line: SourceLine,
  { tokens, highlighted, marked, slots }: Colouring,
) {
  return (
    <>
      <div
        data-highlighted={highlighted ? "" : undefined}
        className="group/line relative flex pr-10 data-highlighted:bg-brand/9 data-highlighted:before:absolute data-highlighted:before:inset-y-0 data-highlighted:before:left-0 data-highlighted:before:w-0.5 data-highlighted:before:bg-brand"
      >
        {slots?.gutter === true ? (
          <LineLead
            line={line.number}
            count={slots.count}
            unread={slots.unread}
            open={slots.open}
            onToggle={slots.onToggle}
          />
        ) : null}
        <span
          aria-hidden="true"
          className="w-14 shrink-0 pr-4 text-right text-muted-foreground/70 tabular-nums select-none group-data-highlighted/line:text-brand"
        >
          {line.number}
        </span>
        <span
          {...lineAttribute(marked ? line.number : null)}
          className="min-w-0 flex-1 wrap-anywhere whitespace-pre-wrap"
        >
          {line.text === "" ? (
            EMPTY_LINE
          ) : (
            <TokenLine
              text={line.text}
              tokens={tokens}
              line={line.number - 1}
            />
          )}
        </span>
      </div>
      {slots?.open === true ? <LineThreads onHost={slots.onHost} /> : null}
    </>
  );
}

function SourceLines({ document, language, lines, comments }: CodeReaderProps) {
  const list = useRef<MeasuredVirtualListHandle>(null);
  const shownKey = useRef<string | null>(null);
  const selectedOnce = useRef(false);
  const from = lines?.from ?? null;
  const openAt = useReadingPosition(list, {
    key: document.id,
    view: "source",
    fingerprint: document.fingerprint,
  });
  const scrolledTo = useRef(openAt === null ? null : from);
  const { text } = document;
  const sourceRows = linesOf(text);
  const rows: readonly SourceRow[] =
    comments?.outdated === true
      ? [...sourceRows, { kind: "outdated", onEnd: comments.onEnd }]
      : sourceRows;
  const slots = slotsOf(comments);
  const selectedLine =
    comments?.marks.find((mark) => mark.id === comments.selected)?.line ?? null;
  const selectedKey =
    comments?.outdated === true && comments.selectedOutdated
      ? OUTDATED_ROW_KEY
      : selectedLine === null
        ? null
        : String(selectedLine);
  const marking = comments ?? null;
  useLineMarks({ handle: list, comments: marking });
  useFindRows({
    corpus: `source\n${document.fingerprint}`,
    parts: () => sourceRows.map((row) => row.text),
    keyOf: (row) => String(row + 1),
    handle: list,
  });
  const tokens = useTokens(
    language === null
      ? null
      : {
          fingerprint: document.fingerprint,
          target: { kind: "source" },
          language,
          code: text,
        },
  );

  useLayoutEffect(() => {
    if (scrolledTo.current === from) return;
    scrolledTo.current = from;
    if (from === null) return;
    list.current?.scrollToKey(String(Math.max(1, from - LINES_ABOVE)), {
      align: "start",
    });
  }, [from]);

  useLayoutEffect(() => {
    if (shownKey.current === selectedKey) return;
    shownKey.current = selectedKey;
    if (selectedKey === null) return;
    const first = !selectedOnce.current;
    selectedOnce.current = true;
    if (first && (from !== null || openAt !== null)) return;
    const handle = list.current;
    const view = handle?.scrollElement() ?? null;
    if (handle === null || view === null) return;
    const top = handle.startOfKey(selectedKey);
    const shown =
      top >= view.scrollTop &&
      top + LINE_HEIGHT <= view.scrollTop + view.clientHeight;
    if (shown) return;
    handle.scrollToKey(selectedKey, { align: "center" });
  }, [selectedKey, from, openAt]);

  return (
    <MeasuredVirtualList
      role="document"
      aria-label={`${document.name}, source`}
      tabIndex={0}
      data-source-comments={comments === undefined ? undefined : ""}
      className="relative min-h-0 flex-1 overflow-y-auto bg-background font-mono text-source text-code-foreground outline-none [overflow-anchor:none]"
      rows={rows}
      rowKey={lineKey}
      estimateHeight={lineHeight}
      renderRow={(row) =>
        row.kind === "outdated" ? (
          <SourceOutdated onEnd={row.onEnd} />
        ) : (
          renderLine(row, {
            tokens,
            highlighted: holdsLine(lines, row.number),
            marked: marking !== null,
            slots: slots?.(row.number) ?? null,
          })
        )
      }
      overscan={OVERSCAN}
      paddingStart={TOP}
      paddingEnd={BOTTOM}
      openAt={openAt}
      handle={list}
    />
  );
}

export function CodeReader({
  document,
  language,
  lines,
  comments,
}: CodeReaderProps) {
  return (
    <SourceLines
      key={document.fingerprint}
      document={document}
      language={language}
      lines={lines}
      comments={comments}
    />
  );
}
