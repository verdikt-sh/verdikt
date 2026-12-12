import { CodeXml } from "lucide-react";

import { ShortcutHint } from "~/components/shortcut-hint";
import { Button } from "~/components/ui/button";
import {
  SegmentedControl,
  SegmentedControlItem,
} from "~/components/ui/segmented-control";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "~/components/ui/tooltip";
import type { ReaderView } from "~/features/reader/lib/reader-document";

type ViewSwitchProps = {
  view: ReaderView;
  onViewChange: (view: ReaderView) => void;
  compact: boolean;
};

const VIEWS = [
  { view: "rendered", label: "Rendered", tooltip: "Show it rendered" },
  { view: "source", label: "Source", tooltip: "Show its source" },
] as const;

function CompactSwitch({
  view,
  onViewChange,
}: Omit<ViewSwitchProps, "compact">) {
  const source = view === "source";
  const other = source ? "rendered" : "source";
  const tooltip = VIEWS.find((item) => item.view === other)?.tooltip;
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <Button
          variant="toggle-muted"
          size="icon-sm"
          aria-label="Source"
          aria-pressed={source}
          onClick={() => {
            onViewChange(other);
          }}
        >
          <CodeXml aria-hidden="true" />
        </Button>
      </TooltipTrigger>
      <TooltipContent>
        {tooltip} <ShortcutHint id="switch-view" />
      </TooltipContent>
    </Tooltip>
  );
}

export function ViewSwitch({ view, onViewChange, compact }: ViewSwitchProps) {
  if (compact) return <CompactSwitch view={view} onViewChange={onViewChange} />;
  return (
    <SegmentedControl size="label" aria-label="View">
      {VIEWS.map((item) => (
        <Tooltip key={item.view}>
          <TooltipTrigger asChild>
            <SegmentedControlItem
              size="label"
              aria-current={item.view === view ? "page" : undefined}
              onClick={() => {
                onViewChange(item.view);
              }}
            >
              {item.label}
            </SegmentedControlItem>
          </TooltipTrigger>
          <TooltipContent>
            {item.tooltip}{" "}
            {item.view !== view && <ShortcutHint id="switch-view" />}
          </TooltipContent>
        </Tooltip>
      ))}
    </SegmentedControl>
  );
}
