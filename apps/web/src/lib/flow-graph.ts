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

export type GraphFrame = Box & {
  id: string;
  label: string;
  nodes: GraphNode[];
  edges: GraphEdge[];
};

export type FlowGraph = {
  width: number;
  height: number;
  nodes: GraphNode[];
  lanes: GraphLane[];
  joins: string[];
  frames: GraphFrame[];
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

export type FrameToLay = { label: string; steps: readonly StepToLay[] };

type FramesToLay = ReadonlyMap<string, FrameToLay>;

type Laid = Graph<GraphLabel, NodeLabel, EdgeLabel>;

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

type Keys = {
  scope: string;
  out: (id: string) => string;
  into: (id: string | null) => string;
};

const NODE = { width: 224, height: 52 };

const LANE = { width: 184, height: 72 };

const END = { width: 64, height: 28 };

const LABEL_HEIGHT = 18;

const LABEL_PADDING = 12;

const LABEL_CHAR = 6.5;

const END_KEY = "end";

function keyOf(id: string | null): string {
  return id === null ? END_KEY : `step:${id}`;
}

function frameKeyOf(id: string): string {
  return `frame:${id}`;
}

function innerKeyOf(frame: string, id: string): string {
  return `sub:${frame}:${id}`;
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
    keys,
  }: {
    forward: readonly EdgeOfStep[];
    conflicts: readonly string[];
    keys: Keys;
  },
): EdgeToLay[] {
  const fan = lanes.map((lane) => ({
    edge: { answer: null, to: lane.id, taken: true },
    from: lane.step,
    back: false,
    name: `${lane.id}#in`,
    tail: keys.out(lane.step),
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
      head: keys.into(edge.to),
      label: null,
    })),
  );
  return [...fan, ...join];
}

function edgesToLay(
  steps: readonly StepToLay[],
  laid: { lanes: readonly LaneToLay[]; keys: Keys },
): EdgeToLay[] {
  const { lanes, keys } = laid;
  const order = new Map(steps.map(({ id }, index) => [id, index]));
  return steps.flatMap((step, index) => {
    const own = lanes.filter((lane) => lane.step === step.id);
    const isBack = (edge: EdgeOfStep): boolean =>
      edge.to !== null && (order.get(edge.to) ?? Infinity) <= index;
    const direct = step.next.flatMap((edge, at): EdgeToLay[] => {
      const back = isBack(edge);
      if (!back && own.length > 0) return [];
      const from = keys.out(step.id);
      const to = keys.into(edge.to);
      return [
        {
          edge,
          from: step.id,
          back,
          name: `${keys.scope}${step.id}#${String(at)}`,
          tail: back ? to : from,
          head: back ? from : to,
          label: labelSize(edge.answer),
        },
      ];
    });
    return own.length === 0
      ? direct
      : [
          ...laneEdges(own, {
            forward: step.next.filter((edge) => !isBack(edge)),
            conflicts: step.conflicts ?? [],
            keys,
          }),
          ...direct,
        ];
  });
}

function joinsOf(edges: readonly EdgeToLay[]): string[] {
  const joins = edges.flatMap(({ tail, edge }) =>
    tail.startsWith("lane:") && edge.to !== null ? [edge.to] : [],
  );
  return [...new Set(joins)];
}

function framedSteps(frame: FrameToLay): FrameToLay["steps"] {
  return frame.steps.map(({ id, next }) => ({
    id,
    next: next.filter(({ to }) => to !== null),
  }));
}

function outerKeys(frames: FramesToLay): Keys {
  const inner = (id: string, at: "first" | "last"): string | null => {
    const steps = frames.get(id)?.steps ?? [];
    const step = at === "first" ? steps[0] : steps.at(-1);
    return step === undefined ? null : innerKeyOf(id, step.id);
  };
  return {
    scope: "",
    out: (id) => inner(id, "last") ?? keyOf(id),
    into: (id) => (id === null ? END_KEY : (inner(id, "first") ?? keyOf(id))),
  };
}

function innerKeys(frame: string): Keys {
  return {
    scope: `${frame}/`,
    out: (id) => innerKeyOf(frame, id),
    into: (id) => (id === null ? END_KEY : innerKeyOf(frame, id)),
  };
}

function framesOf(
  steps: readonly StepToLay[],
  frames: FramesToLay,
): Map<string, FrameToLay> {
  return new Map(
    steps.flatMap(({ id }) => {
      const frame = frames.get(id);
      return frame === undefined || frame.steps.length === 0
        ? []
        : [[id, frame] as const];
    }),
  );
}

function graphOf(
  steps: readonly StepToLay[],
  laid: {
    frames: FramesToLay;
    lanes: readonly LaneToLay[];
    edges: readonly EdgeToLay[];
  },
): Laid {
  const { frames, lanes, edges } = laid;
  const graph: Laid = new Graph({
    multigraph: true,
    compound: frames.size > 0,
  });
  graph.setGraph({
    rankdir: "TB",
    nodesep: 40,
    ranksep: 44,
    edgesep: 20,
    marginx: 16,
    marginy: 16,
  });
  for (const step of steps) {
    const frame = frames.get(step.id);
    if (frame === undefined) {
      graph.setNode(keyOf(step.id), { ...NODE });
      continue;
    }
    graph.setNode(frameKeyOf(step.id), { width: 0, height: 0 });
    for (const inner of frame.steps) {
      graph.setNode(innerKeyOf(step.id, inner.id), { ...NODE });
      graph.setParent(innerKeyOf(step.id, inner.id), frameKeyOf(step.id));
    }
  }
  for (const lane of lanes) graph.setNode(laneKeyOf(lane.id), { ...LANE });
  if (edges.some(({ head, tail }) => head === END_KEY || tail === END_KEY)) {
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

function laidEdges(graph: Laid, edges: readonly EdgeToLay[]): GraphEdge[] {
  return edges.map(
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
  );
}

function laidFrame(
  graph: Laid,
  framed: { id: string; frame: FrameToLay; edges: readonly EdgeToLay[] },
): GraphFrame {
  const { id, frame, edges } = framed;
  const label = graph.node(frameKeyOf(id));
  return {
    id,
    label: frame.label,
    ...boxAt(label, { width: label.width, height: label.height }),
    nodes: frame.steps.map((step) => ({
      id: step.id,
      ...boxAt(graph.node(innerKeyOf(id, step.id)), NODE),
    })),
    edges: laidEdges(graph, edges),
  };
}

export function flowGraph(
  steps: readonly StepToLay[],
  given: FramesToLay = new Map(),
): FlowGraph {
  const frames = framesOf(steps, given);
  const lanes = lanesToLay(steps);
  const edges = edgesToLay(steps, { lanes, keys: outerKeys(frames) });
  const inner = [...frames].map(([id, frame]) => ({
    id,
    frame,
    edges: edgesToLay(framedSteps(frame), { lanes: [], keys: innerKeys(id) }),
  }));
  const graph = graphOf(steps, {
    frames,
    lanes,
    edges: [...edges, ...inner.flatMap((framed) => framed.edges)],
  });
  const { width = 0, height = 0 } = graph.graph();
  const endLabel = graph.hasNode(END_KEY) ? graph.node(END_KEY) : undefined;
  return {
    width,
    height,
    nodes: steps
      .filter(({ id }) => !frames.has(id))
      .map(({ id }) => ({ id, ...boxAt(graph.node(keyOf(id)), NODE) })),
    lanes: lanes.map((lane) => ({
      ...lane,
      ...boxAt(graph.node(laneKeyOf(lane.id)), LANE),
    })),
    joins: joinsOf(edges),
    frames: inner.map((framed) => laidFrame(graph, framed)),
    end: endLabel === undefined ? null : boxAt(endLabel, END),
    edges: laidEdges(graph, edges),
  };
}
