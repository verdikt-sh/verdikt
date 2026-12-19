import {
  Graph,
  layout,
  type EdgeLabel,
  type GraphLabel,
  type NodeLabel,
} from "@dagrejs/dagre";
import type { ChangedEdge, StepEdge } from "@repo/sdk";

export type Box = { x: number; y: number; width: number; height: number };

type Point = { x: number; y: number };

export type GraphNode = Box & { id: string };

type EdgeChange = ChangedEdge["change"];

export type GraphEdge = {
  from: string;
  to: string | null;
  answer: string | null;
  taken: boolean;
  change: EdgeChange | null;
  back: boolean;
  points: Point[];
  label: Box | null;
};

export type FlowGraph = {
  width: number;
  height: number;
  nodes: GraphNode[];
  end: Box | null;
  edges: GraphEdge[];
};

type Size = { width: number; height: number };

type EdgeOfStep = StepEdge & { change?: EdgeChange };

type StepToLay = { id: string; next: readonly EdgeOfStep[] };

type EdgeToLay = {
  edge: EdgeOfStep;
  from: string;
  back: boolean;
  name: string;
  tail: string;
  head: string;
  label: Size | null;
};

const NODE = { width: 224, height: 52 };

const END = { width: 64, height: 28 };

const LABEL_HEIGHT = 18;

const LABEL_PADDING = 12;

const LABEL_CHAR = 6.5;

const END_KEY = "end";

function keyOf(id: string | null): string {
  return id === null ? END_KEY : `step:${id}`;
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

function edgesToLay(steps: readonly StepToLay[]): EdgeToLay[] {
  const order = new Map(steps.map(({ id }, index) => [id, index]));
  return steps.flatMap((step, index) =>
    step.next.map((edge, at) => {
      const back =
        edge.to !== null && (order.get(edge.to) ?? Infinity) <= index;
      const from = keyOf(step.id);
      const to = keyOf(edge.to);
      return {
        edge,
        from: step.id,
        back,
        name: `${step.id}#${String(at)}`,
        tail: back ? to : from,
        head: back ? from : to,
        label: labelSize(edge.answer),
      };
    }),
  );
}

function graphOf(steps: readonly StepToLay[], edges: readonly EdgeToLay[]) {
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
  const edges = edgesToLay(steps);
  const graph = graphOf(steps, edges);
  const { width = 0, height = 0 } = graph.graph();
  const endLabel = graph.hasNode(END_KEY) ? graph.node(END_KEY) : undefined;
  return {
    width,
    height,
    nodes: steps.map(({ id }) => ({
      id,
      ...boxAt(graph.node(keyOf(id)), NODE),
    })),
    end: endLabel === undefined ? null : boxAt(endLabel, END),
    edges: edges.map(({ edge, from, back, name, tail, head, label }) => {
      const laid = graph.edge(tail, head, name);
      const points = (laid.points ?? []).map(({ x, y }) => ({ x, y }));
      return {
        from,
        to: edge.to,
        answer: edge.answer,
        taken: edge.taken,
        change: edge.change ?? null,
        back,
        points: back ? points.toReversed() : points,
        label: label === null ? null : boxAt(laid, label),
      };
    }),
  };
}
