import { useEffect, useEffectEvent, useRef } from "react";

import {
  NO_RESULT,
  useFind,
} from "~/features/reader/components/find/find-context";
import type {
  FromFrame,
  ToFrame,
} from "~/features/reader/lib/html/frame-agent";
import { withFrameAgent } from "~/features/reader/lib/html/frame-document";
import { framePoint, type Point } from "~/features/reader/lib/html/page-zoom";
import { wheelFactor } from "~/features/reader/lib/mermaid/zoom";
import { htmlScroll } from "~/features/reader/stores/html-scroll";
import { htmlZoom, useHtmlZoom } from "~/features/reader/stores/html-zoom";
import { documentFrameUrl } from "~/lib/host";

type HtmlReaderProps = {
  title: string;
  tabKey: string;
  html: string;
  fingerprint: string;
  shown: boolean;
};

const FAR = 10_000_000;

const WHEEL_DELTA = 1000;

const PINCH_DELTA = 50;

const LINE = 16;

type Parsed = (data: object) => FromFrame | null;

const PARSERS: Readonly<Record<string, Parsed>> = {
  loaded: () => ({ type: "loaded" }),
  scrolled: (data) => {
    const x = "x" in data ? offset(data.x) : null;
    const y = "y" in data ? offset(data.y) : null;
    return x === null || y === null ? null : { type: "scrolled", x, y };
  },
  pinch: (data) => {
    const x = "x" in data ? offset(data.x) : null;
    const y = "y" in data ? offset(data.y) : null;
    const deltaY = "deltaY" in data ? delta(data.deltaY) : null;
    if (
      x === null ||
      y === null ||
      deltaY === null ||
      !("pinch" in data) ||
      typeof data.pinch !== "boolean"
    ) {
      return null;
    }
    return { type: "pinch", x, y, deltaY, pinch: data.pinch };
  },
  pan: (data) => {
    const x = "x" in data ? delta(data.x) : null;
    const y = "y" in data ? delta(data.y) : null;
    return x === null || y === null ? null : { type: "pan", x, y };
  },
  key: (data) =>
    "key" in data && data.key === "Escape"
      ? { type: "key", key: "Escape" }
      : null,
  found: (data) =>
    "total" in data &&
    typeof data.total === "number" &&
    "current" in data &&
    typeof data.current === "number"
      ? { type: "found", total: data.total, current: data.current }
      : null,
};

function offset(value: unknown): number | null {
  if (typeof value !== "number" || !Number.isFinite(value)) return null;
  return Math.round(Math.min(Math.max(value, 0), FAR));
}

function delta(value: unknown): number | null {
  if (typeof value !== "number" || !Number.isFinite(value)) return null;
  return Math.min(Math.max(value, -WHEEL_DELTA), WHEEL_DELTA);
}

function fromFrame(data: unknown): FromFrame | null {
  if (
    typeof data !== "object" ||
    data === null ||
    !("type" in data) ||
    typeof data.type !== "string" ||
    !Object.hasOwn(PARSERS, data.type)
  ) {
    return null;
  }
  return PARSERS[data.type]?.(data) ?? null;
}

function isReady(data: unknown): boolean {
  return (
    typeof data === "object" &&
    data !== null &&
    "type" in data &&
    data.type === "ready"
  );
}

export function HtmlReader({
  title,
  tabKey,
  html,
  fingerprint,
  shown,
}: HtmlReaderProps) {
  const frame = useRef<HTMLIFrameElement>(null);
  const loaded = useRef(false);
  const { active, query, move, report, close } = useFind();
  const handled = useRef(move.count);
  const box = useRef<HTMLDivElement>(null);
  const view = useHtmlZoom(tabKey);
  const zoomed = view.zoom > 1;

  const send = (message: ToFrame) => {
    frame.current?.contentWindow?.postMessage(message, "*");
  };

  const tell = useEffectEvent((asked: string, step: 0 | 1 | -1) => {
    send({ type: "find", query: asked, move: step });
  });

  const sizeOf = () => ({
    width: box.current?.clientWidth ?? 0,
    height: box.current?.clientHeight ?? 0,
  });

  const zoomAt = (at: Point, wheel: { deltaY: number; pinch: boolean }) => {
    htmlZoom.pinch(tabKey, {
      factor: wheelFactor({
        deltaY: wheel.deltaY,
        ctrlKey: wheel.pinch && Math.abs(wheel.deltaY) < PINCH_DELTA,
      }),
      at,
      box: sizeOf(),
    });
  };

  const tellZoomed = useEffectEvent((now: boolean) => {
    send({ type: "zoomed", zoomed: now });
  });

  const leave = useEffectEvent(() => {
    if (active) {
      close();
      return;
    }
    document.dispatchEvent(
      new KeyboardEvent("keydown", { key: "Escape", bubbles: true }),
    );
  });

  const documentToSend = useEffectEvent(() =>
    withFrameAgent(html, htmlScroll.recall({ key: tabKey, fingerprint })),
  );

  const arrived = useEffectEvent((message: FromFrame) => {
    switch (message.type) {
      case "loaded": {
        loaded.current = true;
        tellZoomed(zoomed);
        if (active) tell(query, 0);
        break;
      }
      case "scrolled": {
        htmlScroll.remember(
          { key: tabKey, fingerprint },
          {
            x: message.x,
            y: message.y,
          },
        );
        break;
      }
      case "found": {
        report({
          current: message.current,
          total: message.total,
          pending: false,
        });
        break;
      }
      case "key": {
        leave();
        break;
      }
      case "pinch": {
        zoomAt(framePoint(htmlZoom.viewOf(tabKey), message), message);
        break;
      }
      case "pan": {
        const rest = htmlZoom.pan(tabKey, {
          by: { x: message.x, y: message.y },
          box: sizeOf(),
        });
        const scale = htmlZoom.viewOf(tabKey).zoom;
        if (rest.x !== 0 || rest.y !== 0) {
          send({ type: "scroll", x: rest.x / scale, y: rest.y / scale });
        }
        break;
      }
    }
  });

  useEffect(() => {
    loaded.current = false;
    if (!shown) return;
    const sent = new WeakSet<Window>();
    const onMessage = (event: MessageEvent) => {
      const target = frame.current?.contentWindow ?? null;
      if (target === null || event.source !== target) return;
      if (isReady(event.data)) {
        if (sent.has(target)) return;
        sent.add(target);
        target.postMessage({ type: "document", html: documentToSend() }, "*");
        return;
      }
      const message = fromFrame(event.data);
      if (message !== null) arrived(message);
    };
    window.addEventListener("message", onMessage);
    return () => {
      window.removeEventListener("message", onMessage);
    };
  }, [shown]);

  const sync = useEffectEvent(
    (state: { active: boolean; query: string; count: number }) => {
      const moved = state.count !== handled.current;
      handled.current = state.count;
      if (!state.active) {
        if (loaded.current) tell("", 0);
        report(NO_RESULT);
        return;
      }
      if (loaded.current) tell(state.query, moved ? move.step : 0);
    },
  );

  useEffect(() => {
    sync({ active, query, count: move.count });
  }, [active, query, move.count]);

  useEffect(() => {
    if (loaded.current) tellZoomed(zoomed);
  }, [zoomed]);

  const pinched = useEffectEvent((event: WheelEvent) => {
    const element = box.current;
    if (element === null || (!event.ctrlKey && !event.metaKey)) return;
    event.preventDefault();
    const deltaY = delta(
      event.deltaMode === WheelEvent.DOM_DELTA_LINE
        ? event.deltaY * LINE
        : event.deltaY,
    );
    if (deltaY === null) return;
    const edge = element.getBoundingClientRect();
    zoomAt(
      { x: event.clientX - edge.left, y: event.clientY - edge.top },
      { deltaY, pinch: event.ctrlKey },
    );
  });

  useEffect(() => {
    const element = box.current;
    if (element === null) return;
    const onWheel = (event: WheelEvent) => {
      pinched(event);
    };
    element.addEventListener("wheel", onWheel, { passive: false });
    return () => {
      element.removeEventListener("wheel", onWheel);
    };
  }, []);

  const refit = useEffectEvent(() => {
    htmlZoom.fit(tabKey, sizeOf());
  });

  useEffect(() => {
    const element = box.current;
    if (element === null) return;
    const watching = new ResizeObserver(() => {
      refit();
    });
    watching.observe(element);
    return () => {
      watching.disconnect();
    };
  }, []);

  return (
    <div
      ref={box}
      className="relative min-h-0 flex-1 overflow-hidden bg-muted/40"
    >
      {shown && (
        <iframe
          key={fingerprint}
          ref={frame}
          title={title}
          sandbox="allow-scripts"
          referrerPolicy="no-referrer"
          src={documentFrameUrl ?? undefined}
          style={{
            "--page-zoom": view.zoom,
            "--page-x": `${view.x}px`,
            "--page-y": `${view.y}px`,
          }}
          className="absolute inset-0 size-full origin-top-left translate-x-(--page-x) translate-y-(--page-y) scale-(--page-zoom) border-0 bg-report-canvas"
        />
      )}
    </div>
  );
}
