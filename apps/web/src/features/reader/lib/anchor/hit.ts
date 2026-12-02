type PointRegistry = {
  highlightsFromPoint: (
    x: number,
    y: number,
  ) => readonly { ranges: readonly AbstractRange[] }[];
};

function pointable(registry: object): registry is PointRegistry {
  return (
    "highlightsFromPoint" in registry &&
    typeof registry.highlightsFromPoint === "function"
  );
}

function rangesAtPoint(point: {
  x: number;
  y: number;
}): readonly AbstractRange[] {
  if (typeof CSS === "undefined" || !("highlights" in CSS)) return [];
  const registry: object = CSS.highlights;
  if (!pointable(registry)) return [];
  return registry
    .highlightsFromPoint(point.x, point.y)
    .flatMap((hit) => hit.ranges);
}

export function threadsAt({
  point,
  owners,
}: {
  point: { x: number; y: number };
  owners: ReadonlyMap<AbstractRange, string>;
}): readonly string[] {
  const found = new Set<string>();
  for (const range of rangesAtPoint(point)) {
    const owner = owners.get(range);
    if (owner !== undefined) found.add(owner);
  }
  return [...found];
}
