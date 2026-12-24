import { type ReactNode, type RefObject, useEffect, useRef } from "react";

import { FlowGraphEdges } from "~/components/flow-graph-edges";
import { PlacedBox } from "~/components/placed-box";
import { ReadOnlyBadge } from "~/components/read-only-badge";
import { Badge } from "~/components/ui/badge";
import { Card } from "~/components/ui/card";
import { ZoomControls } from "~/components/zoom-controls";
import { useZoomPan } from "~/hooks/use-zoom-pan";
import { cn } from "~/lib/cn";
import type { FlowGraph, GraphFrame } from "~/lib/flow-graph";
import { hostPlatform } from "~/lib/host";
import { commandKeyOn } from "~/lib/shortcut-keys";

export type FlowGraphLayout = "framed" | "filled";

type FlowGraphFrameProps = {
  graph: FlowGraph;
  focusOnShow: boolean;
  layout?: FlowGraphLayout;
  besideList?: boolean;
  readable?: number;
  opensOn?: string | null;
  over?: RefObject<HTMLElement | null> | undefined;
  children: ReactNode;
};

const LARGEST_FIT = 1;

const READABLE = 0.85;

function openingOf(
  { nodes }: FlowGraph,
  { readable, opensOn }: { readable: number; opensOn: string | null },
) {
  const on = nodes.find(({ id }) => id === opensOn);
  if (on !== undefined) {
    return {
      readable,
      start: { x: on.x + on.width / 2, y: on.y + on.height / 2 },
      centred: true,
    };
  }
  const [first] = nodes;
  return {
    readable,
    start:
      first === undefined
        ? { x: 0, y: 0 }
        : { x: first.x + first.width / 2, y: first.y },
  };
}

export function GraphFrameBox({
  frame,
  children,
}: {
  frame: GraphFrame;
  children: ReactNode;
}) {
  return (
    <div role="group" aria-label={frame.label} data-frame={frame.id}>
      <PlacedBox box={frame}>
        <div className="relative size-full">
          <Card size="figure" edge="dashed" className="size-full" />
          <Badge
            variant="edge"
            className="absolute -top-2.5 left-3 whitespace-nowrap"
          >
            {frame.label}
          </Badge>
        </div>
      </PlacedBox>
      {children}
    </div>
  );
}

export function FlowGraphFrame({
  graph,
  focusOnShow,
  layout = "framed",
  besideList = false,
  readable = READABLE,
  opensOn = null,
  over,
  children,
}: FlowGraphFrameProps) {
  const filled = layout === "filled";
  const canvas = useRef<HTMLDivElement>(null);
  const layer = useRef<HTMLDivElement>(null);
  const level = useRef<HTMLSpanElement>(null);
  const zoom = useZoomPan(
    { canvas, layer, keys: canvas, level, over },
    {
      drawing: graph,
      enabled: true,
      wheel: filled ? "pans" : "zooms-with-a-modifier",
      largestFit: LARGEST_FIT,
      opensAt: filled ? openingOf(graph, { readable, opensOn }) : undefined,
      fitMargin: filled ? "shrinks" : "fixed",
      besideList,
    },
  );
  useEffect(() => {
    if (focusOnShow) canvas.current?.focus();
  }, [focusOnShow]);
  return (
    <div
      role="group"
      aria-label="Flow graph"
      data-layout={layout}
      className={cn(
        "@container relative flex min-w-0 flex-col",
        filled ? "h-full flex-1" : "h-105 flex-auto",
      )}
    >
      {filled ? (
        <Card
          size="list"
          className={cn(
            "absolute bottom-2 z-10",
            over === undefined ? "right-2" : "left-2 hidden @2xl:flex",
          )}
        >
          <div className="px-1 py-0.5">
            <ZoomControls zoom={zoom} level={level} />
          </div>
        </Card>
      ) : (
        <div className="flex items-center justify-between gap-2 border-b px-2 py-1">
          <ReadOnlyBadge />
          <p className="hidden text-detail-muted @lg:block">
            {`Drag to move · ${commandKeyOn(hostPlatform)} + scroll to zoom`}
          </p>
          <ZoomControls zoom={zoom} level={level} />
        </div>
      )}
      <div
        ref={canvas}
        tabIndex={-1}
        data-zoom-canvas=""
        className="outline-none focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:ring-inset"
      >
        <div
          ref={layer}
          data-zoom-layer=""
          style={{
            "--box-width": `${graph.width}px`,
            "--box-height": `${graph.height}px`,
          }}
          className="h-(--box-height) w-(--box-width)"
        >
          <FlowGraphEdges graph={graph} />
          {children}
          {graph.lanes.map((lane) => (
            <PlacedBox key={lane.id} box={lane}>
              <Card
                size="tile"
                edge="dashed"
                data-lane={lane.id}
                className="size-full justify-center"
              >
                <span className="flex min-w-0 flex-col items-center gap-0.5">
                  <span className="max-w-full truncate font-mono text-detail-muted">
                    {`own · ${lane.label}`}
                  </span>
                  <span className="max-w-full truncate font-mono text-item">
                    {lane.name}
                  </span>
                  <span className="max-w-full truncate text-detail-muted">
                    {lane.does}
                  </span>
                </span>
              </Card>
            </PlacedBox>
          ))}
          {graph.end !== null && (
            <PlacedBox box={graph.end}>
              <Badge variant="hint">end</Badge>
            </PlacedBox>
          )}
        </div>
      </div>
    </div>
  );
}
