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

type Parsed = (data: object) => FromFrame | null;

const PARSERS: Readonly<Record<string, Parsed>> = {
  loaded: () => ({ type: "loaded" }),
  scrolled: (data) => {
    const x = "x" in data ? offset(data.x) : null;
    const y = "y" in data ? offset(data.y) : null;
    return x === null || y === null ? null : { type: "scrolled", x, y };
  },
  measured: (data) => {
    const width = "width" in data ? offset(data.width) : null;
    const viewport = "viewport" in data ? offset(data.viewport) : null;
    return width === null || viewport === null
      ? null
      : { type: "measured", width, viewport };
  },
  zoom: (data) =>
    "to" in data &&
    (data.to === "in" || data.to === "out" || data.to === "actual")
      ? { type: "zoom", to: data.to }
      : null,
  "zoom-wheel": (data) => {
    if (
      !("deltaY" in data) ||
      typeof data.deltaY !== "number" ||
      !Number.isFinite(data.deltaY) ||
      !("pinch" in data) ||
      typeof data.pinch !== "boolean"
    ) {
      return null;
    }
    return {
      type: "zoom-wheel",
      deltaY: Math.min(Math.max(data.deltaY, -WHEEL_DELTA), WHEEL_DELTA),
      pinch: data.pinch,
    };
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
  const level = useHtmlZoom(tabKey);

  const tell = useEffectEvent((asked: string, step: ToFrame["move"]) => {
    frame.current?.contentWindow?.postMessage(
      { type: "find", query: asked, move: step } satisfies ToFrame,
      "*",
    );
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
      case "zoom": {
        htmlZoom.zoom(tabKey, message.to);
        break;
      }
      case "zoom-wheel": {
        htmlZoom.scale(
          tabKey,
          wheelFactor({ deltaY: message.deltaY, ctrlKey: message.pinch }),
        );
        break;
      }
      case "measured": {
        htmlZoom.measured(tabKey, {
          width: message.width,
          viewport: message.viewport,
        });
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

  return (
    <div className="relative min-h-0 flex-1 overflow-hidden bg-muted/40">
      {shown && (
        <iframe
          key={fingerprint}
          ref={frame}
          title={title}
          sandbox="allow-scripts"
          referrerPolicy="no-referrer"
          src={documentFrameUrl ?? undefined}
          style={{
            "--page-zoom": level,
            "--page-box": `${100 / level}%`,
          }}
          className="absolute top-0 left-0 size-(--page-box) origin-top-left scale-(--page-zoom) border-0 bg-report-canvas"
        />
      )}
    </div>
  );
}
