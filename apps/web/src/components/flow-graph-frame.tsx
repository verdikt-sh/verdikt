import { type ReactNode, useEffect, useRef } from "react";

import { FlowGraphEdges } from "~/components/flow-graph-edges";
import { PlacedBox } from "~/components/placed-box";
import { ReadOnlyBadge } from "~/components/read-only-badge";
import { Badge } from "~/components/ui/badge";
import { Card } from "~/components/ui/card";
import { ZoomControls } from "~/components/zoom-controls";
import { useZoomPan } from "~/hooks/use-zoom-pan";
import type { FlowGraph, GraphFrame } from "~/lib/flow-graph";
import { hostPlatform } from "~/lib/host";
import { commandKeyOn } from "~/lib/shortcut-keys";

export type FlowGraphLayout = "framed" | "filled";

type FlowGraphFrameProps = {
  graph: FlowGraph;
  focusOnShow: boolean;
  layout?: FlowGraphLayout;
  children: ReactNode;
};

const LARGEST_FIT = 1;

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
  children,
}: FlowGraphFrameProps) {
  const canvas = useRef<HTMLDivElement>(null);
  const layer = useRef<HTMLDivElement>(null);
  const level = useRef<HTMLSpanElement>(null);
  const zoom = useZoomPan(
    { canvas, layer, keys: canvas, level },
    {
      drawing: graph,
      enabled: true,
      wheel: "zooms-with-a-modifier",
      largestFit: LARGEST_FIT,
      fitMargin: layout === "filled" ? "shrinks" : "fixed",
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
      className="relative flex h-105 min-w-0 flex-1 flex-col data-[layout=filled]:h-full"
    >
      {layout === "framed" ? (
        <div className="flex items-center justify-between gap-2 border-b px-2 py-1">
          <ReadOnlyBadge />
          <p className="hidden text-detail-muted sm:block">
            {`Drag to move · ${commandKeyOn(hostPlatform)} + scroll to zoom`}
          </p>
          <ZoomControls zoom={zoom} level={level} />
        </div>
      ) : (
        <Card
          size="snippet"
          edge="border"
          className="absolute right-2 bottom-2 z-10"
        >
          <div className="p-1">
            <ZoomControls zoom={zoom} level={level} />
          </div>
        </Card>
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
