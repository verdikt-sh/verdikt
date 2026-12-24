export type Size = { width: number; height: number };

export type Point = { x: number; y: number };

export type View = { k: number; x: number; y: number };

export const KEY_IN = 1.25;

export const KEY_OUT = 0.8;

export const PAN_STEP = 48;

const MIN_SCALE = 0.25;

const MAX_SCALE = 6;

const FIT_MARGIN = 112;

const OPENING_TOP = 34;
const SHRUNK_SHARE = 3;

type Edges = { left: number; top: number };

export type FitMargin = "fixed" | "shrinks";

const WHEEL_RATE = 0.0022;

const PINCH_RATE = 0.012;

function room(side: number, margin: FitMargin): number {
  const spared =
    margin === "shrinks"
      ? Math.min(FIT_MARGIN, side / SHRUNK_SHARE)
      : FIT_MARGIN;
  return Math.max(side - spared, 1);
}

export function clearRoom({
  canvas,
  over,
  narrowest,
}: {
  canvas: Size & Edges;
  over: Edges;
  narrowest: number;
}): Size {
  const beside = over.left - canvas.left;
  return beside >= narrowest
    ? { width: beside, height: canvas.height }
    : { width: canvas.width, height: Math.max(over.top - canvas.top, 1) };
}

function bounded(k: number, fitK: number): number {
  return Math.min(MAX_SCALE, Math.max(Math.min(MIN_SCALE, fitK), k));
}

export function fit(
  canvas: Size,
  drawing: Size & { largest?: number | undefined; margin?: FitMargin },
): View {
  const margin = drawing.margin ?? "fixed";
  const natural = Math.min(
    room(canvas.width, margin) / drawing.width,
    room(canvas.height, margin) / drawing.height,
    drawing.largest ?? MAX_SCALE,
  );
  const k = bounded(natural, natural);
  return {
    k,
    x: (canvas.width - drawing.width * k) / 2,
    y: (canvas.height - drawing.height * k) / 2,
  };
}

export function opening(
  canvas: Size,
  {
    readable,
    start,
    centred = false,
    ...drawing
  }: {
    readable: number;
    start: Point;
    centred?: boolean | undefined;
  } & Parameters<typeof fit>[1],
): View {
  const whole = fit(canvas, drawing);
  if (whole.k >= readable) {
    return whole;
  }
  const width = drawing.width * readable;
  return {
    k: readable,
    x:
      width <= canvas.width
        ? (canvas.width - width) / 2
        : canvas.width / 2 - start.x * readable,
    y: centred
      ? canvas.height / 2 - start.y * readable
      : OPENING_TOP - start.y * readable,
  };
}

export function zoomAt(
  view: View,
  change: { factor: number; at: Point; fitK: number },
): View {
  const wanted = bounded(view.k * change.factor, change.fitK);
  const k =
    change.factor < 1 ? Math.min(view.k, wanted) : Math.max(view.k, wanted);
  if (k === view.k) return view;
  const { at } = change;
  return {
    k,
    x: at.x - ((at.x - view.x) / view.k) * k,
    y: at.y - ((at.y - view.y) / view.k) * k,
  };
}

export function wheelPan(wheel: { deltaX: number; deltaY: number }): Point {
  return { x: -wheel.deltaX, y: -wheel.deltaY };
}

export function pan(view: View, by: Point): View {
  return { k: view.k, x: view.x + by.x, y: view.y + by.y };
}

export function wheelFactor(wheel: {
  deltaY: number;
  ctrlKey: boolean;
}): number {
  return Math.exp(-wheel.deltaY * (wheel.ctrlKey ? PINCH_RATE : WHEEL_RATE));
}
