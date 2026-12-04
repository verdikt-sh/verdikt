export type ZoomStep = "in" | "out" | "actual";

export type PageWidth = { width: number; viewport: number };

export const ACTUAL_SIZE = 1;

export const MIN_ZOOM = 0.25;

export const MAX_ZOOM = 5;

const STEPS = [
  0.25, 0.33, 0.5, 0.67, 0.75, 0.8, 0.9, 1, 1.1, 1.25, 1.5, 1.75, 2, 2.5, 3, 4,
  5,
] as const;

const SAME = 0.005;

function bounded(zoom: number): number {
  return Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, zoom));
}

export function zoomedIn(zoom: number): number {
  return STEPS.find((step) => step > zoom + SAME) ?? MAX_ZOOM;
}

export function zoomedOut(zoom: number): number {
  return STEPS.findLast((step) => step < zoom - SAME) ?? MIN_ZOOM;
}

export function scaled(zoom: number, factor: number): number {
  if (!Number.isFinite(factor) || factor <= 0) return zoom;
  return bounded(zoom * factor);
}

export function fitWidth(zoom: number, page: PageWidth): number {
  if (page.width <= 0 || page.viewport <= 0) return zoom;
  return bounded(Math.min(ACTUAL_SIZE, (zoom * page.viewport) / page.width));
}

export function overflows(page: PageWidth): boolean {
  return page.width > page.viewport + 1;
}
