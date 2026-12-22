import {
  Graph,
  layout,
  type EdgeLabel,
  type GraphLabel,
  type NodeLabel,
} from "@dagrejs/dagre";
import type { ChangedEdge, StepEdge } from "@repo/sdk";

import type { StepLane } from "~/lib/lanes";

export type Box = { x: number; y: number; width: number; height: number };

type Point = { x: number; y: number };

export type GraphNode = Box & { id: string };

type GraphLane = Box & {
  id: string;
  step: string;
  label: string;
  name: string;
  does: string;
};

type EdgeChange = ChangedEdge["change"];

export type GraphEdge = {
  from: string;
  to: string | null;
  answer: string | null;
  taken: boolean;
  change: EdgeChange | null;
  conflict: boolean;
  back: boolean;
  points: Point[];
  label: Box | null;
};

export type FlowGraph = {
  width: number;
  height: number;
  nodes: GraphNode[];
  lanes: GraphLane[];
  joins: string[];
  end: Box | null;
  edges: GraphEdge[];
};

type Size = { width: number; height: number };

type EdgeOfStep = StepEdge & { change?: EdgeChange };

type StepToLay = {
  id: string;
  next: readonly EdgeOfStep[];
  lanes?: readonly StepLane[];
  conflicts?: readonly string[];
};

type LaneToLay = Omit<GraphLane, keyof Box>;

type EdgeToLay = {
  edge: EdgeOfStep;
  conflict?: boolean;
  from: string;
  back: boolean;
  name: string;
  tail: string;
  head: string;
  label: Size | null;
};

const NODE = { width: 224, height: 52 };

const END = { width: 64, height: 28 };

const LANE = { width: 184, height: 72 };

const LABEL_HEIGHT = 18;

const LABEL_PADDING = 12;

const LABEL_CHAR = 6.5;

const END_KEY = "end";

function keyOf(id: string | null): string {
  return id === null ? END_KEY : `step:${id}`;
}

function laneKeyOf(id: string): string {
  return `lane:${id}`;
}

function lanesToLay(steps: readonly StepToLay[]): LaneToLay[] {
  return steps.flatMap(({ id, lanes = [] }) =>
    lanes.map(({ worktree, name, does }) => ({
      id: `${id}/${worktree}`,
      step: id,
      label: worktree,
      name,
      does,
    })),
  );
}

function labelSize(answer: string | null): Size | null {
  return answer === null
    ? null
    : {
        width: LABEL_PADDING + answer.length * LABEL_CHAR,
        height: LABEL_HEIGHT,
      };
}

function boxAt(label: NodeLabel | EdgeLabel, size: Size): Box {
  return {
    x: (label.x ?? 0) - size.width / 2,
    y: (label.y ?? 0) - size.height / 2,
    width: size.width,
    height: size.height,
  };
}

function laneEdges(
  lanes: readonly LaneToLay[],
  {
    forward,
    conflicts,
  }: { forward: readonly EdgeOfStep[]; conflicts: readonly string[] },
): EdgeToLay[] {
  const fan = lanes.map((lane) => ({
    edge: { answer: null, to: lane.id, taken: true },
    from: lane.step,
    back: false,
    name: `${lane.id}#in`,
    tail: keyOf(lane.step),
    head: laneKeyOf(lane.id),
    label: null,
  }));
  const join = forward.flatMap((edge, at) =>
    lanes.map((lane) => ({
      edge: { ...edge, answer: null },
      conflict: conflicts.includes(lane.label),
      from: lane.id,
      back: false,
      name: `${lane.id}#${String(at)}`,
      tail: laneKeyOf(lane.id),
      head: keyOf(edge.to),
      label: null,
    })),
  );
  return [...fan, ...join];
}

function edgesToLay(
  steps: readonly StepToLay[],
  lanes: readonly LaneToLay[],
): EdgeToLay[] {
  const order = new Map(steps.map(({ id }, index) => [id, index]));
  return steps.flatMap((step, index) => {
    const own = lanes.filter((lane) => lane.step === step.id);
    const isBack = (edge: EdgeOfStep): boolean =>
      edge.to !== null && (order.get(edge.to) ?? Infinity) <= index;
    const laid = step.next.flatMap((edge, at): EdgeToLay[] => {
      const back = isBack(edge);
      if (!back && own.length > 0) return [];
      const from = keyOf(step.id);
      const to = keyOf(edge.to);
      return [
        {
          edge,
          from: step.id,
          back,
          name: `${step.id}#${String(at)}`,
          tail: back ? to : from,
          head: back ? from : to,
          label: labelSize(edge.answer),
        },
      ];
    });
    return own.length === 0
      ? laid
      : [
          ...laneEdges(own, {
            forward: step.next.filter((edge) => !isBack(edge)),
            conflicts: step.conflicts ?? [],
          }),
          ...laid,
        ];
  });
}

function joinsOf(edges: readonly EdgeToLay[]): string[] {
  const joins = edges.flatMap(({ tail, edge }) =>
    tail.startsWith("lane:") && edge.to !== null ? [edge.to] : [],
  );
  return [...new Set(joins)];
}

function graphOf(
  {
    steps,
    lanes,
  }: { steps: readonly StepToLay[]; lanes: readonly LaneToLay[] },
  edges: readonly EdgeToLay[],
) {
  const graph = new Graph<GraphLabel, NodeLabel, EdgeLabel>({
    multigraph: true,
  });
  graph.setGraph({
    rankdir: "TB",
    nodesep: 40,
    ranksep: 44,
    edgesep: 20,
    marginx: 16,
    marginy: 16,
  });
  for (const step of steps) graph.setNode(keyOf(step.id), { ...NODE });
  for (const lane of lanes) graph.setNode(laneKeyOf(lane.id), { ...LANE });
  if (edges.some(({ edge }) => edge.to === null)) {
    graph.setNode(END_KEY, { ...END });
  }
  for (const { tail, head, name, label } of edges) {
    graph.setEdge(
      tail,
      head,
      label === null ? { minlen: 1 } : { minlen: 1, ...label, labelpos: "c" },
      name,
    );
  }
  layout(graph);
  return graph;
}

export function flowGraph(steps: readonly StepToLay[]): FlowGraph {
  const lanes = lanesToLay(steps);
  const edges = edgesToLay(steps, lanes);
  const graph = graphOf({ steps, lanes }, edges);
  const { width = 0, height = 0 } = graph.graph();
  const endLabel = graph.hasNode(END_KEY) ? graph.node(END_KEY) : undefined;
  return {
    width,
    height,
    nodes: steps.map(({ id }) => ({
      id,
      ...boxAt(graph.node(keyOf(id)), NODE),
    })),
    lanes: lanes.map((lane) => ({
      ...lane,
      ...boxAt(graph.node(laneKeyOf(lane.id)), LANE),
    })),
    joins: joinsOf(edges),
    end: endLabel === undefined ? null : boxAt(endLabel, END),
    edges: edges.map(
      ({ edge, conflict, from, back, name, tail, head, label }) => {
        const laid = graph.edge(tail, head, name);
        const points = (laid.points ?? []).map(({ x, y }) => ({ x, y }));
        return {
          from,
          to: edge.to,
          answer: edge.answer,
          taken: edge.taken,
          change: edge.change ?? null,
          conflict: conflict ?? false,
          back,
          points: back ? points.toReversed() : points,
          label: label === null ? null : boxAt(laid, label),
        };
      },
    ),
  };
}
