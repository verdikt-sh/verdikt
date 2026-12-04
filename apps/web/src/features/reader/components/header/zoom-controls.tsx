import { Minus, Plus, Scan } from "lucide-react";

import { Button } from "~/components/ui/button";
import { Kbd, KbdGroup } from "~/components/ui/kbd";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "~/components/ui/tooltip";
import type { ZoomStep } from "~/features/reader/lib/html/page-zoom";
import { htmlZoom, useHtmlZoom } from "~/features/reader/stores/html-zoom";
import { formatPercent } from "~/lib/format";
import { hostPlatform } from "~/lib/host";

type ZoomControlsProps = { zoomKey: string; platform?: string | null };

const ZOOM_KEYS: Readonly<Record<string, ZoomStep>> = {
  "=": "in",
  "+": "in",
  "-": "out",
  "0": "actual",
};

function Hint({
  label,
  keys,
  platform,
}: {
  label: string;
  keys: readonly string[];
  platform: string | null;
}) {
  return (
    <TooltipContent>
      <span>{label}</span>
      {platform !== null && keys.length > 0 && (
        <KbdGroup>
          <Kbd>{platform === "darwin" ? "⌘" : "Ctrl"}</Kbd>
          {keys.map((key) => (
            <Kbd key={key}>{key}</Kbd>
          ))}
        </KbdGroup>
      )}
    </TooltipContent>
  );
}

export function ZoomControls({
  zoomKey,
  platform = hostPlatform,
}: ZoomControlsProps) {
  const level = useHtmlZoom(zoomKey);
  const onKeyDown = (event: React.KeyboardEvent) => {
    if (!event.metaKey && !event.ctrlKey) return;
    const to = ZOOM_KEYS[event.key];
    if (to === undefined) return;
    event.preventDefault();
    htmlZoom.zoom(zoomKey, to);
  };
  return (
    <div role="group" aria-label="Zoom" className="mr-1 flex items-center">
      <Tooltip>
        <TooltipTrigger asChild>
          <Button
            variant="ghost-muted"
            onKeyDown={onKeyDown}
            size="icon-sm"
            aria-label="Zoom out"
            className="hidden @min-[430px]:inline-flex"
            onClick={() => {
              htmlZoom.zoom(zoomKey, "out");
            }}
          >
            <Minus aria-hidden="true" />
          </Button>
        </TooltipTrigger>
        <Hint label="Zoom out" keys={["−"]} platform={platform} />
      </Tooltip>
      <Tooltip>
        <TooltipTrigger asChild>
          <Button
            variant="ghost-muted"
            onKeyDown={onKeyDown}
            size="xs"
            aria-label={`Zoom ${formatPercent(level)}, back to 100%`}
            onClick={() => {
              htmlZoom.zoom(zoomKey, "actual");
            }}
          >
            <span className="inline-block min-w-8 text-center tabular-nums">
              {formatPercent(level)}
            </span>
          </Button>
        </TooltipTrigger>
        <Hint label="Back to 100%" keys={["0"]} platform={platform} />
      </Tooltip>
      <Tooltip>
        <TooltipTrigger asChild>
          <Button
            variant="ghost-muted"
            onKeyDown={onKeyDown}
            size="icon-sm"
            aria-label="Zoom in"
            className="hidden @min-[430px]:inline-flex"
            onClick={() => {
              htmlZoom.zoom(zoomKey, "in");
            }}
          >
            <Plus aria-hidden="true" />
          </Button>
        </TooltipTrigger>
        <Hint label="Zoom in" keys={["+"]} platform={platform} />
      </Tooltip>
      <Tooltip>
        <TooltipTrigger asChild>
          <Button
            variant="ghost-muted"
            onKeyDown={onKeyDown}
            size="icon-sm"
            aria-label="Fit to width"
            onClick={() => {
              htmlZoom.fit(zoomKey);
            }}
          >
            <Scan aria-hidden="true" />
          </Button>
        </TooltipTrigger>
        <Hint label="Fit to width" keys={[]} platform={platform} />
      </Tooltip>
    </div>
  );
}
