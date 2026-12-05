export type PageView = { zoom: number; x: number; y: number };

export type Box = { width: number; height: number };

export type Point = { x: number; y: number };

export const ACTUAL_SIZE: PageView = { zoom: 1, x: 0, y: 0 };

export const MAX_ZOOM = 5;

const SNAP = 1.02;

function within(value: number, [low, high]: readonly [number, number]): number {
  return Math.min(high, Math.max(low, value));
}

export function clamped(view: PageView, box: Box): PageView {
  const zoom = view.zoom < SNAP ? 1 : Math.min(view.zoom, MAX_ZOOM);
  if (zoom === 1) return ACTUAL_SIZE;
  return {
    zoom,
    x: within(view.x, [box.width * (1 - zoom), 0]),
    y: within(view.y, [box.height * (1 - zoom), 0]),
  };
}

export function zoomedAt(
  view: PageView,
  change: { factor: number; at: Point; box: Box },
): PageView {
  const { factor, at, box } = change;
  if (!Number.isFinite(factor) || factor <= 0) return view;
  const zoom = within(view.zoom * factor, [1, MAX_ZOOM]);
  const ratio = zoom / view.zoom;
  return clamped(
    {
      zoom,
      x: at.x - (at.x - view.x) * ratio,
      y: at.y - (at.y - view.y) * ratio,
    },
    box,
  );
}

export function panned(
  view: PageView,
  change: { by: Point; box: Box },
): { view: PageView; rest: Point } {
  const wanted = { x: view.x - change.by.x, y: view.y - change.by.y };
  const next = clamped({ zoom: view.zoom, ...wanted }, change.box);
  return {
    view: next,
    rest: { x: next.x - wanted.x, y: next.y - wanted.y },
  };
}

export function framePoint(view: PageView, inFrame: Point): Point {
  return {
    x: view.x + inFrame.x * view.zoom,
    y: view.y + inFrame.y * view.zoom,
  };
}
