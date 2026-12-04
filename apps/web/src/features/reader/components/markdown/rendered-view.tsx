import "~/features/reader/components/markdown/anchors.css";
import "~/features/reader/components/markdown/markdown.css";
import "~/features/reader/components/markdown/rendered-view.css";
import { useEffect, useEffectEvent, useRef, useState } from "react";

import { PointTooltip } from "~/components/ui/point-tooltip";
import {
  MeasuredVirtualList,
  type MeasuredVirtualListHandle,
  type VirtualWindow,
} from "~/components/virtual-list";
import { BlockView } from "~/features/reader/components/markdown/block-view";
import { FrontmatterBlock } from "~/features/reader/components/markdown/frontmatter-block";
import { LinkTooltip } from "~/features/reader/components/markdown/link-tooltip";
import {
  type RenderedRow,
  rowHeight,
  rowKey,
  rowsOf,
} from "~/features/reader/components/markdown/rendered-rows";
import { UnitCounts } from "~/features/reader/components/markdown/unit-counts";
import { OutlineColumn } from "~/features/reader/components/toc/outline-column";
import type { TocEntry } from "~/features/reader/components/toc/outline-list";
import { OutlineRail } from "~/features/reader/components/toc/outline-rail";
import { useAnchorRows } from "~/features/reader/hooks/use-anchor-rows";
import {
  inListItem,
  useCommentHosts,
} from "~/features/reader/hooks/use-comment-hosts";
import { useFindRows } from "~/features/reader/hooks/use-find-rows";
import { useLinkTooltip } from "~/features/reader/hooks/use-link-tooltip";
import { useOpeningScroll } from "~/features/reader/hooks/use-opening-scroll";
import { useReaderAtLeast } from "~/features/reader/hooks/use-reader-at-least";
import { useThreadReveal } from "~/features/reader/hooks/use-thread-reveal";
import type { AnchorMark } from "~/features/reader/lib/anchor/paint";
import {
  type OpenUnit,
  rowComments,
  threadsByUnit,
  type UnitCount,
} from "~/features/reader/lib/anchor/unit-threads";
import { rowParts } from "~/features/reader/lib/find/parts";
import {
  type CoveredBlocks,
  coveredBlocks,
  type LineRange,
  lineRangeOf,
} from "~/features/reader/lib/line-range";
import type {
  Block,
  ParsedDocument,
} from "~/features/reader/lib/markdown/block";
import type {
  ReaderLinks,
  ResolvedPaths,
} from "~/features/reader/lib/reader-document";
import {
  blockKey,
  OUTDATED_ROW_KEY,
} from "~/features/reader/lib/reading/block-key";
import {
  currentAnchor,
  reportedAnchor,
} from "~/features/reader/lib/reading/current-anchor";
import type { AnchorCapture } from "~/lib/comment-anchor";
import { isOutsideLink } from "~/lib/open-outside";

type RenderedViewProps = {
  name: string;
  fingerprint: string;
  parsed: ParsedDocument;
  lines: LineRange | null;
  initialAnchor: string | null;
  onAnchorChange: (anchor: string | null) => void;
  links: ReaderLinks;
  targets: ResolvedPaths;
  marks: readonly AnchorMark[];
  selected: string | null;
  unread: ReadonlySet<string>;
  draft: AnchorCapture | null;
  onSelect: ((threadId: string | null) => void) | null;
  onCapture: ((capture: AnchorCapture | null) => void) | null;
  onHost: ((under: HTMLElement | null) => void) | null;
  outdated: boolean;
  onEnd: ((end: HTMLElement | null) => void) | null;
  selectedOutdated: boolean;
};

type BlockRowProps = {
  block: Block;
  index: number;
  highlighted: boolean;
  edge: string | undefined;
  view: RowView;
  counts: readonly UnitCount[];
  open: OpenUnit | null;
  onToggle: (unit: number) => void;
  onHost: (under: HTMLElement | null) => void;
};

type RowView = {
  name: string;
  fingerprint: string;
  targets: ResolvedPaths;
  links: ReaderLinks;
};

const OVERSCAN = 8;
const TOP = 44;
const BOTTOM = 96;
const OUTLINED_WIDTH = 868;
const ANCHOR_DELAY = 160;
const OUTLINED_LIST =
  "relative min-h-0 flex-1 overflow-y-auto pr-8 pl-6 outline-none [overflow-anchor:none]";
const RAIL_LIST =
  "relative -ml-2 min-h-0 flex-1 overflow-y-auto pr-11 pl-4 outline-none [overflow-anchor:none]";

function ignoreHost(): void {}

function tocEntriesOf(parsed: ParsedDocument): TocEntry[] {
  return parsed.outline
    .filter((entry, index) => index !== 0 || entry.level !== 1)
    .map((entry) => ({
      anchor: entry.anchor,
      level: entry.level,
      text: entry.text,
      file: parsed.blocks[entry.block]?.kind === "change",
    }));
}

function blockOf(parsed: ParsedDocument, anchor: string | null): number | null {
  if (anchor === null) return null;
  const index = parsed.blocks.findIndex((block) => block.anchor === anchor);
  return index === -1 ? null : index;
}

function edgeOf(covered: CoveredBlocks, index: number): string {
  return [index === covered.first && "first", index === covered.last && "last"]
    .filter(Boolean)
    .join(" ");
}

function BlockRow({
  block,
  index,
  highlighted,
  edge,
  view,
  counts,
  open,
  onToggle,
  onHost,
}: BlockRowProps) {
  const [element, setElement] = useState<HTMLDivElement | null>(null);
  useCommentHosts({ element, open, onHost });
  return (
    <div
      ref={setElement}
      data-row-key={blockKey(index)}
      data-block={index}
      data-highlighted={highlighted ? "" : undefined}
      data-edge={edge}
      className="relative mx-auto max-w-reader-column pt-(--block-gap)"
      style={{ "--block-gap": `${block.gap}px` }}
    >
      <BlockView
        block={block}
        name={view.name}
        fingerprint={view.fingerprint}
        index={index}
        targets={view.targets}
        links={view.links}
      />
      {open !== null && !inListItem(open) ? (
        <div data-comment-host="" data-find-skip="" ref={onHost} />
      ) : null}
      <UnitCounts element={element} counts={counts} onToggle={onToggle} />
    </div>
  );
}

function linkOf(target: EventTarget | null): Element | null {
  return target instanceof Element
    ? target.closest("[data-target], a[href]")
    : null;
}

export function RenderedView({
  name,
  fingerprint,
  parsed,
  lines,
  initialAnchor,
  onAnchorChange,
  links,
  targets,
  marks,
  selected,
  unread,
  draft,
  onSelect,
  onCapture,
  onHost,
  outdated,
  onEnd,
  selectedOutdated,
}: RenderedViewProps) {
  const [root, setRoot] = useState<HTMLDivElement | null>(null);
  const list = useRef<MeasuredVirtualListHandle>(null);
  const timer = useRef(0);
  const reported = useRef(initialAnchor);
  const pending = useRef(initialAnchor);
  const readAt = useRef<number | null>(null);
  const [opening] = useState(() =>
    lines === null ? blockOf(parsed, initialAnchor) : null,
  );
  const [active, setActive] = useState(opening === null ? null : initialAnchor);
  const outlined = useReaderAtLeast(root, OUTLINED_WIDTH);
  const tooltipAnchor = useLinkTooltip(root);
  const rows = rowsOf(parsed, outdated);
  const covered = lines === null ? null : coveredBlocks(parsed.blocks, lines);
  const firstCovered = covered?.first ?? null;
  useFindRows({
    corpus: `rendered\n${fingerprint}`,
    parts: () => rowParts(parsed),
    keyOf: (row) => {
      const held = rows[row];
      return held === undefined ? "" : rowKey(held);
    },
    handle: list,
  });
  useAnchorRows({
    root,
    handle: list,
    marks,
    selected,
    draft,
    blocks: parsed.blocks.map((block) => block.units),
    onCapture,
    onSelect,
  });
  const threads = threadsByUnit(marks);
  const placement = marks.find((mark) => mark.id === selected)?.placement;
  const chosen = draft?.placement ?? placement ?? null;
  const placedAt = placement === undefined ? null : blockKey(placement.block);
  const target = selectedOutdated ? OUTDATED_ROW_KEY : placedAt;
  useThreadReveal({ list, root, selected, target });
  useOpeningScroll({ list, opening, firstCovered });

  const report = (anchor: string | null) => {
    window.clearTimeout(timer.current);
    pending.current = anchor;
    if (anchor === reported.current) return;
    reported.current = anchor;
    onAnchorChange(anchor);
  };

  const flush = useEffectEvent(() => {
    report(pending.current);
  });

  const pick = (anchor: string | null) => {
    const block = blockOf(parsed, anchor);
    setActive(anchor);
    window.clearTimeout(timer.current);
    reported.current = anchor;
    pending.current = anchor;
    onAnchorChange(anchor);
    if (block === null) {
      list.current?.scrollToTop();
    } else {
      list.current?.scrollToKey(blockKey(block), { align: "start" });
    }
  };

  const follow = useEffectEvent((event: Event) => {
    const link = linkOf(event.target);
    if (link === null) return;
    const resolved = targets.get(link.getAttribute("data-path") ?? "");
    if (resolved !== undefined && link.hasAttribute("data-target")) {
      event.preventDefault();
      links.onOpenPath(
        resolved,
        lineRangeOf(link.getAttribute("data-lines") ?? ""),
      );
      return;
    }
    const href = link.getAttribute("href");
    if (event.type !== "click" || href === null) return;
    event.preventDefault();
    if (href.startsWith("#")) {
      const anchor = decodeURIComponent(href.slice(1));
      if (blockOf(parsed, anchor) !== null) pick(anchor);
    } else if (isOutsideLink(href)) {
      links.onOpenLink(href);
    }
  });

  const closeThread = useEffectEvent((event: KeyboardEvent) => {
    if (selected === null || onSelect === null) return;
    event.preventDefault();
    event.stopPropagation();
    onSelect(null);
  });

  useEffect(() => {
    if (root === null) return;
    const click = (event: MouseEvent) => {
      follow(event);
    };
    const key = (event: KeyboardEvent) => {
      if (event.key === "Enter") follow(event);
      else if (event.key === "Escape") closeThread(event);
    };
    root.addEventListener("click", click);
    root.addEventListener("keydown", key);
    return () => {
      root.removeEventListener("click", click);
      root.removeEventListener("keydown", key);
    };
  }, [root]);

  useEffect(
    () => () => {
      flush();
    },
    [],
  );

  const onWindowChange = (view: VirtualWindow) => {
    if (view.scrollOffset === readAt.current && !view.atEnd) return;
    readAt.current = view.scrollOffset;
    const reading = {
      headings: parsed.outline.map((entry) => ({
        anchor: entry.anchor,
        top: list.current?.startOfKey(blockKey(entry.block)) ?? 0,
      })),
      scrollOffset: view.scrollOffset,
      atEnd: view.atEnd,
    };
    const anchor = currentAnchor(reading);
    if (anchor !== active) setActive(anchor);
    if (!view.byUser) return;
    const urlAnchor = reportedAnchor(reading);
    window.clearTimeout(timer.current);
    pending.current = urlAnchor;
    timer.current = window.setTimeout(() => {
      report(urlAnchor);
    }, ANCHOR_DELAY);
  };

  const renderRow = (row: RenderedRow) => {
    if (row.kind === "outdated") {
      return (
        <div
          data-row-key={OUTDATED_ROW_KEY}
          className="mx-auto max-w-reader-column"
        >
          <div data-comment-host="" data-find-skip="" ref={onEnd} />
        </div>
      );
    }
    if (row.kind === "frontmatter") {
      return (
        <div className="mx-auto max-w-reader-column">
          <FrontmatterBlock fields={row.fields} />
        </div>
      );
    }
    const highlighted =
      covered !== null &&
      row.index >= covered.first &&
      row.index <= covered.last;
    const comments = rowComments({
      index: row.index,
      units: row.block.units,
      threads,
      chosen,
      selected,
      unread,
    });
    return (
      <BlockRow
        block={row.block}
        index={row.index}
        highlighted={highlighted}
        edge={highlighted ? edgeOf(covered, row.index) : undefined}
        view={{ name, fingerprint, targets, links }}
        counts={comments.counts}
        open={comments.open}
        onToggle={(unit) => {
          onSelect?.(comments.toggled(unit));
        }}
        onHost={onHost ?? ignoreHost}
      />
    );
  };

  const title = parsed.outline[0]?.text ?? name;
  const entries = tocEntriesOf(parsed);

  return (
    <div
      ref={setRoot}
      data-rendered-view=""
      className="relative flex min-h-0 flex-1"
    >
      {entries.length === 0 ? (
        <div className={outlined ? "w-10 shrink-0" : "w-toc-rail shrink-0"} />
      ) : outlined ? (
        <OutlineColumn
          title={title}
          entries={entries}
          active={active}
          onPick={pick}
        />
      ) : (
        <OutlineRail
          title={title}
          entries={entries}
          active={active}
          onPick={pick}
        />
      )}
      <MeasuredVirtualList
        role="document"
        aria-label={name}
        tabIndex={0}
        className={outlined ? OUTLINED_LIST : RAIL_LIST}
        rows={rows}
        rowKey={rowKey}
        estimateHeight={rowHeight}
        renderRow={renderRow}
        overscan={OVERSCAN}
        paddingStart={TOP}
        paddingEnd={BOTTOM}
        handle={list}
        onWindowChange={onWindowChange}
      />
      <PointTooltip anchor={tooltipAnchor}>
        {tooltipAnchor === null ? null : (
          <LinkTooltip anchor={tooltipAnchor} targets={targets} links={links} />
        )}
      </PointTooltip>
    </div>
  );
}
