import { X } from "lucide-react";
import { type RefObject, useRef } from "react";

import { Button } from "~/components/ui/button";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogTitle,
} from "~/components/ui/dialog";
import { Separator } from "~/components/ui/separator";
import { ZoomControls } from "~/components/zoom-controls";
import { DiagramSource } from "~/features/reader/components/mermaid/diagram-source";
import { DiagramSvg } from "~/features/reader/components/mermaid/diagram-svg";
import { SourceToggle } from "~/features/reader/components/mermaid/source-toggle";
import type { ColouredPart } from "~/features/reader/lib/engine/engine-protocol";
import type { Drawing } from "~/features/reader/lib/mermaid/diagram-engine";
import { useDiagramFace } from "~/features/reader/stores/diagram-faces";
import { useZoomPan } from "~/hooks/use-zoom-pan";

type DiagramOverlayProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  drawing: Drawing;
  code: string;
  label: string;
  part: ColouredPart;
  name: string;
  returnFocusTo: HTMLElement | null;
};

type FrameProps = Omit<
  DiagramOverlayProps,
  "open" | "onOpenChange" | "returnFocusTo"
> & { keys: RefObject<HTMLDivElement | null> };

function OverlayFrame({ drawing, code, label, part, name, keys }: FrameProps) {
  const canvas = useRef<HTMLDivElement>(null);
  const layer = useRef<HTMLDivElement>(null);
  const level = useRef<HTMLSpanElement>(null);
  const [face] = useDiagramFace(part);
  const source = face === "source";
  const zoom = useZoomPan(
    { canvas, layer, keys, level },
    { drawing, enabled: !source },
  );

  return (
    <div ref={keys} tabIndex={-1} data-diagram-overlay={face}>
      <div data-diagram-overlay-head="">
        <DialogTitle size="canvas">
          <span>{label}</span> <span data-diagram-file="">{name}</span>
        </DialogTitle>
        <ZoomControls zoom={zoom} level={level} disabled={source} />
        <div data-diagram-rule="">
          <Separator orientation="vertical" />
        </div>
        <SourceToggle part={part} size="sm" />
        <DialogClose asChild>
          <Button
            variant="ghost-muted"
            size="icon-sm"
            aria-label="Close"
            title="Close (Esc)"
          >
            <X aria-hidden="true" />
          </Button>
        </DialogClose>
      </div>
      {source ? (
        <div data-diagram-overlay-source="">
          <DiagramSource code={code} part={part} badLine={null} />
        </div>
      ) : (
        <div ref={canvas} data-zoom-canvas="">
          <div ref={layer} data-zoom-layer="">
            <DiagramSvg drawing={drawing} label={label} />
          </div>
        </div>
      )}
    </div>
  );
}

export function DiagramOverlay({
  open,
  onOpenChange,
  returnFocusTo,
  ...frame
}: DiagramOverlayProps) {
  const keys = useRef<HTMLDivElement>(null);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        size="canvas"
        layout="flush"
        showCloseButton={false}
        aria-describedby={undefined}
        returnFocusTo={returnFocusTo}
        onOpenAutoFocus={(event) => {
          event.preventDefault();
          keys.current?.focus();
        }}
      >
        <OverlayFrame {...frame} keys={keys} />
      </DialogContent>
    </Dialog>
  );
}
