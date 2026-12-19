import "~/components/zoom-canvas.css";
import { Minus, Plus, Scan } from "lucide-react";
import type { RefObject } from "react";

import { Button } from "~/components/ui/button";
import type { ZoomPan } from "~/hooks/use-zoom-pan";

type ZoomControlsProps = {
  zoom: ZoomPan;
  level: RefObject<HTMLSpanElement | null>;
  disabled?: boolean;
};

export function ZoomControls({ zoom, level, disabled }: ZoomControlsProps) {
  return (
    <div role="group" aria-label="Zoom" data-zoom-controls="">
      <Button
        variant="ghost-muted"
        size="icon-sm"
        aria-label="Zoom out"
        title="Zoom out (−)"
        disabled={disabled}
        onClick={zoom.zoomOut}
      >
        <Minus aria-hidden="true" />
      </Button>
      <span ref={level} data-zoom-level="" />
      <Button
        variant="ghost-muted"
        size="icon-sm"
        aria-label="Zoom in"
        title="Zoom in (+)"
        disabled={disabled}
        onClick={zoom.zoomIn}
      >
        <Plus aria-hidden="true" />
      </Button>
      <Button
        variant="ghost-muted"
        size="sm"
        title="Fit (0)"
        disabled={disabled}
        onClick={zoom.fit}
      >
        <Scan aria-hidden="true" />
        Fit
      </Button>
    </div>
  );
}
