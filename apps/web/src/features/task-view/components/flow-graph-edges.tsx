import { useId } from "react";

import { Badge } from "~/components/ui/badge";
import { PlacedBox } from "~/features/task-view/components/placed-box";
import type { FlowGraph, GraphEdge } from "~/features/task-view/lib/flow-graph";

type FlowGraphEdgesProps = { graph: FlowGraph };

type Arrows = { taken: string; other: string };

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

function EdgeLine({ edge, arrows }: { edge: GraphEdge; arrows: Arrows }) {
  return (
    <path
      d={pathOf(edge.points)}
      fill="none"
      strokeDasharray={edge.back ? "4 3" : undefined}
      markerEnd={`url(#${edge.taken ? arrows.taken : arrows.other})`}
      className={
        edge.taken
          ? "stroke-foreground stroke-2"
          : "stroke-muted-foreground/50 stroke-1"
      }
    />
  );
}

export function FlowGraphEdges({ graph }: FlowGraphEdgesProps) {
  const id = useId();
  const arrows = { taken: `${id}-taken`, other: `${id}-other` };
  return (
    <>
      <svg
        aria-hidden="true"
        width={graph.width}
        height={graph.height}
        className="absolute top-0 left-0 overflow-visible"
      >
        <defs>
          <Arrow id={arrows.taken} className="fill-foreground" />
          <Arrow id={arrows.other} className="fill-muted-foreground/50" />
        </defs>
        {graph.edges.map((edge) => (
          <EdgeLine
            key={nameOf(edge) + String(edge.answer)}
            edge={edge}
            arrows={arrows}
          />
        ))}
      </svg>
      {graph.edges.map((edge) =>
        edge.label === null || edge.answer === null ? null : (
          <PlacedBox
            key={`${nameOf(edge)}:${edge.answer}`}
            box={edge.label}
            hidden
          >
            <Badge variant="edge" data-taken={edge.taken}>
              {edge.answer}
            </Badge>
          </PlacedBox>
        ),
      )}
    </>
  );
}
