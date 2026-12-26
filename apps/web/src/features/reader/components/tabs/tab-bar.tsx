import "~/features/reader/components/tabs/tab-bar.css";
import type { DocumentKind } from "@repo/sdk";
import { useLayoutEffect, useRef, useState } from "react";

import type { OfferedVariant } from "~/api/variant.queries";
import {
  TabStrip,
  TabStripDragChip,
  TabStripDropBar,
} from "~/components/ui/tab-strip";
import { Tab, type TabGestures } from "~/features/reader/components/tabs/tab";
import { useScrollEdges } from "~/features/reader/hooks/use-scroll-edges";
import { type TabDrag, useTabDrag } from "~/features/reader/hooks/use-tab-drag";
import { fileName } from "~/features/reader/lib/file-path";

type TabBarProps = TabGestures & {
  tabs: readonly string[];
  doc: string | null;
  kinds: ReadonlyMap<string, DocumentKind>;
  unreadComments: ReadonlyMap<string, number>;
  variants?: readonly OfferedVariant[] | undefined;
  onMove: (path: string, index: number) => void;
};

const FADE_WIDTH = 16;

const NO_VARIANTS: readonly OfferedVariant[] = [];

function bringShownTabIntoView(strip: HTMLElement | null): void {
  const tab = strip?.querySelector("[data-shown]") ?? null;
  if (strip === null || tab === null) return;
  const bar = strip.getBoundingClientRect();
  const shown = tab.getBoundingClientRect();
  if (shown.left < bar.left) {
    strip.scrollLeft -= bar.left - shown.left + FADE_WIDTH;
  } else if (shown.right > bar.right) {
    strip.scrollLeft += shown.right - bar.right + FADE_WIDTH;
  }
}

function scrollSideways(event: React.WheelEvent<HTMLElement>): void {
  if (Math.abs(event.deltaY) <= Math.abs(event.deltaX)) return;
  event.currentTarget.scrollLeft += event.deltaY;
}

function LiftedTab({ drag }: { drag: TabDrag }) {
  const { dragging, pointer, bar } = drag;
  if (dragging === null || pointer === null) return null;
  return (
    <>
      {bar !== null && (
        <TabStripDropBar
          style={{
            "--drop-left": `${bar.left}px`,
            "--drop-top": `${bar.top}px`,
            "--drop-height": `${bar.height}px`,
          }}
        />
      )}
      <TabStripDragChip
        dropping={bar !== null}
        style={{ "--drag-x": `${pointer.x}px`, "--drag-y": `${pointer.y}px` }}
      >
        <span className="truncate">{fileName(dragging)}</span>
      </TabStripDragChip>
    </>
  );
}

export function TabBar({
  tabs,
  doc,
  kinds,
  unreadComments,
  variants = NO_VARIANTS,
  onClose,
  onMove,
  onOpenFullPage,
}: TabBarProps) {
  const strip = useRef<HTMLDivElement>(null);
  const [element, setElement] = useState<HTMLDivElement | null>(null);
  const attach = (node: HTMLDivElement | null) => {
    strip.current = node;
    setElement(node);
  };
  const edges = useScrollEdges(element);
  const drag = useTabDrag({ strip, paths: tabs, onMove });
  useLayoutEffect(() => {
    if (doc !== null) bringShownTabIntoView(strip.current);
  }, [doc]);
  return (
    <div data-tab-bar="" className="contents">
      <TabStrip
        ref={attach}
        aria-label="Open files"
        className="flex-initial"
        data-overflow-start={edges.start ? "" : undefined}
        data-overflow-end={edges.end ? "" : undefined}
        onWheel={scrollSideways}
      >
        {tabs.map((path) => (
          <Tab
            key={path}
            path={path}
            kind={kinds.get(path) ?? null}
            variants={variants}
            shown={path === doc}
            lifted={path === drag.dragging}
            unread={(unreadComments.get(path) ?? 0) > 0}
            onPointerDown={drag.tabProps(path).onPointerDown}
            onClose={onClose}
            onOpenFullPage={onOpenFullPage}
          />
        ))}
      </TabStrip>
      <LiftedTab drag={drag} />
    </div>
  );
}
