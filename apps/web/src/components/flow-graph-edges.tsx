import { useId } from "react";

import { PlacedBox } from "~/components/placed-box";
import { Badge } from "~/components/ui/badge";
import { CHANGE_TONES, type ChangeTone } from "~/lib/flow-change";
import type { FlowGraph, GraphEdge } from "~/lib/flow-graph";

type FlowGraphEdgesProps = { graph: FlowGraph };

type Look = "taken" | "other" | Exclude<ChangeTone, "none">;

const LINE_CLASSES = {
  taken: "stroke-foreground stroke-2",
  other: "stroke-muted-foreground/50 stroke-1",
  success: "stroke-success stroke-2",
  warning: "stroke-warning stroke-2",
  destructive: "stroke-destructive stroke-2",
} as const satisfies Record<Look, string>;

const ARROW_CLASSES = {
  taken: "fill-foreground",
  other: "fill-muted-foreground/50",
  success: "fill-success",
  warning: "fill-warning",
  destructive: "fill-destructive",
} as const satisfies Record<Look, string>;

const LOOKS = [
  "taken",
  "other",
  "success",
  "warning",
  "destructive",
] as const satisfies readonly Look[];

function arrowOf(id: string, look: Look): string {
  return `${id}-${look}`;
}

function toneOf(edge: GraphEdge): ChangeTone {
  return edge.change === null ? "none" : CHANGE_TONES[edge.change];
}

function lookOf(edge: GraphEdge): Look {
  if (edge.conflict) {
    return "destructive";
  }
  const tone = toneOf(edge);
  if (tone !== "none") {
    return tone;
  }
  return edge.taken ? "taken" : "other";
}

function pathOf(points: GraphEdge["points"]): string {
  return points
    .map(({ x, y }, at) => `${at === 0 ? "M" : "L"}${x} ${y}`)
    .join(" ");
}

function nameOf(edge: GraphEdge): string {
  return `${edge.from}→${edge.to ?? "end"}`;
}

function Arrow({ id, className }: { id: string; className: string }) {
  return (
    <marker
      id={id}
      viewBox="0 0 8 8"
      refX="7"
      refY="4"
      markerWidth="8"
      markerHeight="8"
      orient="auto-start-reverse"
    >
      <path d="M0 0 L8 4 L0 8 z" className={className} />
    </marker>
  );
}

function AddedMark({ id }: { id: string }) {
  return (
    <marker
      id={id}
      viewBox="0 0 8 8"
      refX="4"
      refY="4"
      markerWidth="6"
      markerHeight="6"
    >
      <circle
        cx="4"
        cy="4"
        r="3"
        className={ARROW_CLASSES[CHANGE_TONES.added]}
      />
    </marker>
  );
}

function addedMarkOf(id: string): string {
  return `${id}-added`;
}

function EdgeLine({ edge, id }: { edge: GraphEdge; id: string }) {
  const look = lookOf(edge);
  return (
    <path
      data-testid="flow-edge"
      data-change={edge.change ?? undefined}
      data-conflict={edge.conflict || undefined}
      d={pathOf(edge.points)}
      fill="none"
      strokeDasharray={
        edge.back || edge.change === "removed" ? "4 3" : undefined
      }
      markerEnd={`url(#${arrowOf(id, look)})`}
      markerStart={
        edge.change === "added" ? `url(#${addedMarkOf(id)})` : undefined
      }
      className={LINE_CLASSES[look]}
    />
  );
}

function placedEdgesOf(graph: FlowGraph): { key: string; edge: GraphEdge }[] {
  return [
    ...graph.edges.map((edge) => ({ key: nameOf(edge), edge })),
    ...graph.frames.flatMap((frame) =>
      frame.edges.map((edge) => ({
        key: `${frame.id}/${nameOf(edge)}`,
        edge,
      })),
    ),
  ];
}

export function FlowGraphEdges({ graph }: FlowGraphEdgesProps) {
  const id = useId();
  const edges = placedEdgesOf(graph);
  return (
    <>
      <svg
        aria-hidden="true"
        width={graph.width}
        height={graph.height}
        className="absolute top-0 left-0 overflow-visible"
      >
        <defs>
          {LOOKS.map((look) => (
            <Arrow
              key={look}
              id={arrowOf(id, look)}
              className={ARROW_CLASSES[look]}
            />
          ))}
          <AddedMark id={addedMarkOf(id)} />
        </defs>
        {edges.map(({ key, edge }) => (
          <EdgeLine key={key + String(edge.answer)} edge={edge} id={id} />
        ))}
      </svg>
      {edges.map(({ key, edge }) =>
        edge.label === null || edge.answer === null ? null : (
          <PlacedBox key={`${key}:${edge.answer}`} box={edge.label} hidden>
            <Badge
              variant="edge"
              data-taken={edge.taken}
              data-change={edge.change ?? undefined}
              data-tone={toneOf(edge)}
            >
              {edge.change === "added" ? `+ ${edge.answer}` : edge.answer}
            </Badge>
          </PlacedBox>
        ),
      )}
    </>
  );
}
