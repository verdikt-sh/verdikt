import { useEffect, useEffectEvent, useRef } from "react";

import type { Point } from "~/features/reader/lib/html/page-zoom";
import { wheelFactor } from "~/features/reader/lib/mermaid/zoom";
import {
  documentZoom,
  useDocumentZoom,
} from "~/features/reader/stores/document-zoom";

type ImageReaderProps = {
  tabKey: string;
  name: string;
  file: Blob;
};

const KEY_STEP = 1.25;

const KEY_FACTORS: Readonly<Record<string, number>> = {
  "+": KEY_STEP,
  "=": KEY_STEP,
  "-": 1 / KEY_STEP,
};

export function ImageReader({ tabKey, name, file }: ImageReaderProps) {
  const box = useRef<HTMLDivElement>(null);
  const view = useDocumentZoom(tabKey);

  const sizeOf = () => ({
    width: box.current?.clientWidth ?? 0,
    height: box.current?.clientHeight ?? 0,
  });

  const zoomAt = (factor: number, at: Point) => {
    documentZoom.pinch(tabKey, { factor, at, box: sizeOf() });
  };

  const onKeyDown = useEffectEvent((event: KeyboardEvent) => {
    if (event.metaKey || event.ctrlKey || event.altKey) return;
    if (event.key === "0") {
      event.preventDefault();
      documentZoom.reset(tabKey);
      return;
    }
    const factor = KEY_FACTORS[event.key];
    if (factor === undefined) return;
    event.preventDefault();
    const { width, height } = sizeOf();
    zoomAt(factor, { x: width / 2, y: height / 2 });
  });

  const onWheel = useEffectEvent((event: WheelEvent) => {
    const bounds = box.current?.getBoundingClientRect();
    if (bounds === undefined) return;
    const at = {
      x: event.clientX - bounds.left,
      y: event.clientY - bounds.top,
    };
    if (event.ctrlKey || event.metaKey) {
      event.preventDefault();
      zoomAt(wheelFactor({ deltaY: event.deltaY, ctrlKey: event.ctrlKey }), at);
      return;
    }
    if (view.zoom > 1) {
      documentZoom.pan(tabKey, {
        by: { x: event.deltaX, y: event.deltaY },
        box: sizeOf(),
      });
    }
  });

  useEffect(() => {
    const element = box.current;
    if (element === null) return;
    const keyed = (event: KeyboardEvent) => {
      onKeyDown(event);
    };
    const wheeled = (event: WheelEvent) => {
      onWheel(event);
    };
    element.addEventListener("keydown", keyed);
    element.addEventListener("wheel", wheeled, { passive: false });
    return () => {
      element.removeEventListener("keydown", keyed);
      element.removeEventListener("wheel", wheeled);
    };
  }, []);

  const show = (image: HTMLImageElement) => {
    const url = URL.createObjectURL(file);
    image.src = url;
    return () => {
      URL.revokeObjectURL(url);
    };
  };

  return (
    <div
      ref={box}
      role="region"
      aria-label={name}
      tabIndex={0}
      data-slot="drawn-document"
      className="relative min-h-0 flex-1 overflow-hidden bg-muted/40 outline-none"
    >
      <img
        ref={show}
        alt={name}
        draggable={false}
        style={{
          "--page-zoom": view.zoom,
          "--page-x": `${view.x}px`,
          "--page-y": `${view.y}px`,
        }}
        className="absolute inset-0 size-full origin-top-left translate-x-(--page-x) translate-y-(--page-y) scale-(--page-zoom) object-contain p-4 select-none"
      />
    </div>
  );
}
