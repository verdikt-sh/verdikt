import type { StepEdge } from "@repo/sdk";
import { expect, it } from "vitest";

import { flowGraph } from "~/lib/flow-graph";

function step(id: string, next: StepEdge[]): { id: string; next: StepEdge[] } {
  return { id, next };
}

function edge(to: string | null, answer: string | null = null): StepEdge {
  return { answer, to, taken: false };
}

function centre(box: { x: number; y: number; width: number; height: number }) {
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
}

function distance(
  one: { x: number; y: number },
  other: { x: number; y: number },
): number {
  return Math.hypot(one.x - other.x, one.y - other.y);
}

it("lays the steps out from top to bottom, then the end", () => {
  const graph = flowGraph([
    step("plan", [edge("build")]),
    step("build", [edge("ship")]),
    step("ship", [edge(null)]),
  ]);

  const ys = graph.nodes.map((node) => node.y);
  expect(graph.nodes.map((node) => node.id)).toEqual(["plan", "build", "ship"]);
  expect(ys).toEqual(ys.toSorted((one, other) => one - other));
  expect(graph.end?.y).toBeGreaterThan(ys.at(-1) ?? 0);
  expect(graph.width).toBeGreaterThan(0);
  expect(graph.height).toBeGreaterThan(graph.end?.y ?? 0);
});

it("draws every next: edge with its answer, and marks the ones that go back", () => {
  const graph = flowGraph([
    step("build", [edge("test")]),
    step("test", [edge("ship", "pass"), edge("build", "fail")]),
    step("ship", [edge(null)]),
  ]);

  expect(
    graph.edges.map(({ from, to, answer, back }) => ({
      from,
      to,
      answer,
      back,
    })),
  ).toEqual([
    { from: "build", to: "test", answer: null, back: false },
    { from: "test", to: "ship", answer: "pass", back: false },
    { from: "test", to: "build", answer: "fail", back: true },
    { from: "ship", to: null, answer: null, back: false },
  ]);
  expect(graph.edges[1]?.label).not.toBeNull();
  expect(graph.edges[0]?.label).toBeNull();
});

it("runs a back edge from the step that loops to the step it goes back to", () => {
  const graph = flowGraph([
    step("build", [edge("test")]),
    step("test", [edge("ship", "pass"), edge("build", "fail")]),
    step("ship", [edge(null)]),
  ]);
  const [build, test] = graph.nodes;
  const back = graph.edges.find((one) => one.back);
  const first = back?.points[0];
  const last = back?.points.at(-1);

  expect(build).toBeDefined();
  expect(test).toBeDefined();
  if (
    build === undefined ||
    test === undefined ||
    first === undefined ||
    last === undefined
  ) {
    return;
  }
  expect(distance(first, centre(test))).toBeLessThan(
    distance(first, centre(build)),
  );
  expect(distance(last, centre(build))).toBeLessThan(
    distance(last, centre(test)),
  );
});

it("keeps the taken mark of each edge, and a step that loops on itself", () => {
  const graph = flowGraph([
    step("review", [
      { answer: "again", to: "review", taken: true },
      { answer: "done", to: null, taken: false },
    ]),
  ]);

  expect(
    graph.edges.map(({ to, taken, back }) => ({ to, taken, back })),
  ).toEqual([
    { to: "review", taken: true, back: true },
    { to: null, taken: false, back: false },
  ]);
  expect(graph.edges[0]?.points.length).toBeGreaterThan(1);
});

it("draws no end when no edge reaches it", () => {
  const graph = flowGraph([step("loop", [edge("loop")])]);

  expect(graph.end).toBeNull();
});

it("keeps what a change did to each edge, and no change on an edge that has none", () => {
  const graph = flowGraph([
    {
      id: "plan",
      next: [
        { ...edge("build"), change: "removed" },
        { ...edge("ship"), change: "added" },
      ],
    },
    step("build", [edge("ship")]),
    step("ship", [edge(null)]),
  ]);

  const changeOf = (from: string, to: string) =>
    graph.edges.find((each) => each.from === from && each.to === to)?.change;
  expect(changeOf("plan", "build")).toBe("removed");
  expect(changeOf("plan", "ship")).toBe("added");
  expect(changeOf("build", "ship")).toBeNull();
});
