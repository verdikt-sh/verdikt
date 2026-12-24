import { type RefObject, useLayoutEffect, useRef } from "react";

import { formatPercent } from "~/lib/format";
import {
  fit,
  type FitMargin,
  clearRoom,
  KEY_IN,
  KEY_OUT,
  opening,
  pan,
  PAN_STEP,
  type Point,
  type Size,
  type View,
  wheelFactor,
  wheelPan,
  zoomAt,
} from "~/lib/zoom";

type ZoomPanTargets = {
  canvas: RefObject<HTMLElement | null>;
  layer: RefObject<HTMLElement | null>;
  keys: RefObject<HTMLElement | null>;
  level: RefObject<HTMLElement | null>;
  over?: RefObject<HTMLElement | null> | undefined;
};

type ZoomPanOptions = {
  drawing: Size | null;
  enabled: boolean;
  wheel?: Wheel | undefined;
  largestFit?: number | undefined;
  opensAt?: Opening | undefined;
  besideList?: boolean | undefined;
  fitMargin?: FitMargin;
};

type Opening = { readable: number; start: Point; centred?: boolean };

type Wheel = "zooms" | "zooms-with-a-modifier" | "pans";

const NARROWEST_ROOM = 240;

type Drawn = Parameters<typeof fit>[1] & { opensAt?: Opening | undefined };

export type ZoomPan = {
  zoomIn: () => void;
  zoomOut: () => void;
  fit: () => void;
};

type Elements = {
  canvas: HTMLElement;
  layer: HTMLElement;
  keys: HTMLElement;
  level: HTMLElement;
  over: HTMLElement | null;
};

type Controller = {
  fitted(): boolean;
  refit(): void;
  settleAgain(): void;
  zoomBy(factor: number, at?: Point): void;
  panBy(by: Point): void;
};

const KEY_MOVES: Readonly<Record<string, Point>> = {
  ArrowLeft: { x: PAN_STEP, y: 0 },
  ArrowRight: { x: -PAN_STEP, y: 0 },
  ArrowUp: { x: 0, y: PAN_STEP },
  ArrowDown: { x: 0, y: -PAN_STEP },
};

const LIST_KEYS: ReadonlySet<string> = new Set(["ArrowUp", "ArrowDown"]);

function elementsOf({
  canvas,
  layer,
  keys,
  level,
  over,
}: ZoomPanTargets): Elements | null {
  if (
    canvas.current === null ||
    layer.current === null ||
    keys.current === null ||
    level.current === null
  ) {
    return null;
  }
  return {
    canvas: canvas.current,
    layer: layer.current,
    keys: keys.current,
    level: level.current,
    over: over?.current ?? null,
  };
}

function clearLevel(level: RefObject<HTMLElement | null>): void {
  if (level.current !== null) level.current.textContent = "";
}

function sizeOf(element: HTMLElement): Size {
  return { width: element.clientWidth, height: element.clientHeight };
}

function roomOf({ canvas, over }: Elements): Size {
  return over === null
    ? sizeOf(canvas)
    : clearRoom({
        canvas: canvas.getBoundingClientRect(),
        over: over.getBoundingClientRect(),
        narrowest: NARROWEST_ROOM,
      });
}

function controllerOf(elements: Elements, drawing: Drawn): Controller {
  const { opensAt } = drawing;
  const opened = (): View => {
    const canvas = roomOf(elements);
    return opensAt === undefined
      ? fit(canvas, drawing)
      : opening(canvas, { ...drawing, ...opensAt });
  };
  let settle = opened;
  let view = settle();
  let fitted = true;
  const show = (next: View) => {
    view = next;
    elements.layer.style.transform = `translate(${next.x}px, ${next.y}px) scale(${next.k})`;
    elements.level.textContent = formatPercent(next.k);
  };
  show(view);
  return {
    fitted: () => fitted,
    settleAgain: () => {
      show(settle());
    },
    refit: () => {
      fitted = true;
      settle = () => fit(roomOf(elements), drawing);
      show(settle());
    },
    zoomBy: (factor, at) => {
      const canvas = sizeOf(elements.canvas);
      fitted = false;
      show(
        zoomAt(view, {
          factor,
          at: at ?? { x: canvas.width / 2, y: canvas.height / 2 },
          fitK: fit(canvas, drawing).k,
        }),
      );
    },
    panBy: (by) => {
      fitted = false;
      show(pan(view, by));
    },
  };
}

function keyAction(event: KeyboardEvent): ((zoom: Controller) => void) | null {
  if (event.metaKey || event.ctrlKey) return null;
  const move = KEY_MOVES[event.key];
  if (move !== undefined) return (zoom) => zoom.panBy(move);
  switch (event.key) {
    case "+":
    case "=": {
      return (zoom) => zoom.zoomBy(KEY_IN);
    }
    case "-": {
      return (zoom) => zoom.zoomBy(KEY_OUT);
    }
    case "0": {
      return (zoom) => zoom.refit();
    }
    default: {
      return null;
    }
  }
}

function dragOf(elements: Elements, zoom: Controller): () => void {
  const { canvas } = elements;
  let last: Point | null = null;
  const down = (event: PointerEvent) => {
    if (event.button !== 0) return;
    if (
      event.target instanceof Element &&
      event.target.closest("button, a") !== null
    ) {
      return;
    }
    last = { x: event.clientX, y: event.clientY };
    canvas.setPointerCapture(event.pointerId);
    canvas.setAttribute("data-dragging", "");
  };
  const move = (event: PointerEvent) => {
    if (last === null) return;
    zoom.panBy({ x: event.clientX - last.x, y: event.clientY - last.y });
    last = { x: event.clientX, y: event.clientY };
  };
  const up = () => {
    last = null;
    canvas.removeAttribute("data-dragging");
  };
  canvas.addEventListener("pointerdown", down);
  canvas.addEventListener("pointermove", move);
  canvas.addEventListener("pointerup", up);
  canvas.addEventListener("pointercancel", up);
  return () => {
    canvas.removeEventListener("pointerdown", down);
    canvas.removeEventListener("pointermove", move);
    canvas.removeEventListener("pointerup", up);
    canvas.removeEventListener("pointercancel", up);
  };
}

function listen(
  elements: Elements,
  {
    zoom,
    wheelZooms,
    besideList,
  }: { zoom: Controller; wheelZooms: Wheel; besideList: boolean },
): () => void {
  const { canvas, keys } = elements;
  const wheel = (event: WheelEvent) => {
    if (wheelZooms === "pans" && !event.metaKey && !event.ctrlKey) {
      event.preventDefault();
      zoom.panBy(wheelPan(event));
      return;
    }
    if (
      wheelZooms === "zooms-with-a-modifier" &&
      !event.metaKey &&
      !event.ctrlKey
    ) {
      return;
    }
    event.preventDefault();
    const box = canvas.getBoundingClientRect();
    zoom.zoomBy(wheelFactor(event), {
      x: event.clientX - box.left,
      y: event.clientY - box.top,
    });
  };
  const doubleClick = () => {
    zoom.refit();
  };
  const key = (event: KeyboardEvent) => {
    if (besideList && LIST_KEYS.has(event.key)) return;
    const action = keyAction(event);
    if (action === null) return;
    event.preventDefault();
    action(zoom);
  };
  const resized = new ResizeObserver(() => {
    if (zoom.fitted()) zoom.settleAgain();
  });
  const stopDrag = dragOf(elements, zoom);
  canvas.addEventListener("wheel", wheel, { passive: false });
  canvas.addEventListener("dblclick", doubleClick);
  keys.addEventListener("keydown", key);
  resized.observe(canvas);
  if (elements.over !== null) resized.observe(elements.over);
  return () => {
    canvas.removeEventListener("wheel", wheel);
    canvas.removeEventListener("dblclick", doubleClick);
    keys.removeEventListener("keydown", key);
    resized.disconnect();
    stopDrag();
  };
}

export function useZoomPan(
  targets: ZoomPanTargets,
  {
    drawing,
    enabled,
    wheel = "zooms",
    largestFit,
    opensAt,
    besideList = false,
    fitMargin = "fixed",
  }: ZoomPanOptions,
): ZoomPan {
  const { canvas, layer, keys, level, over } = targets;
  const controller = useRef<Controller | null>(null);
  const width = drawing?.width ?? null;
  const height = drawing?.height ?? null;
  const readable = opensAt?.readable ?? null;
  const startX = opensAt?.start.x ?? 0;
  const startY = opensAt?.start.y ?? 0;
  const centred = opensAt?.centred ?? false;

  useLayoutEffect(() => {
    const elements = elementsOf({ canvas, layer, keys, level, over });
    if (!enabled || width === null || height === null || elements === null) {
      clearLevel(level);
      return;
    }
    const zoom = controllerOf(elements, {
      width,
      height,
      largest: largestFit,
      opensAt:
        readable === null
          ? undefined
          : { readable, start: { x: startX, y: startY }, centred },
      margin: fitMargin,
    });
    controller.current = zoom;
    const stop = listen(elements, { zoom, wheelZooms: wheel, besideList });
    return () => {
      stop();
      controller.current = null;
    };
  }, [
    enabled,
    width,
    height,
    largestFit,
    fitMargin,
    readable,
    startX,
    startY,
    centred,
    wheel,
    besideList,
    canvas,
    layer,
    keys,
    level,
    over,
  ]);

  return {
    zoomIn: () => controller.current?.zoomBy(KEY_IN),
    zoomOut: () => controller.current?.zoomBy(KEY_OUT),
    fit: () => controller.current?.refit(),
  };
}
