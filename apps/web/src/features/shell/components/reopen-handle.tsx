import { ShortcutHint } from "~/components/shortcut-hint";
import { Button } from "~/components/ui/button";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "~/components/ui/tooltip";
import { PANEL_ACTIONS } from "~/features/shell/lib/panel-actions";
import type { PanelSide } from "~/features/shell/lib/panel-layout";

type ReopenHandleProps = {
  side: PanelSide;
  onOpen: () => void;
};

export function ReopenHandle({ side, onOpen }: ReopenHandleProps) {
  const { show: label, shortcut } = PANEL_ACTIONS[side];
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <Button
          variant="edge-handle"
          size="edge-handle"
          aria-label={label}
          data-side={side}
          className="app-no-drag absolute inset-y-0 z-30 my-auto data-[side=right]:right-0 data-[side=sidebar]:left-0"
          onClick={onOpen}
        />
      </TooltipTrigger>
      <TooltipContent side={side === "sidebar" ? "right" : "left"}>
        <span>{label}</span>
        <ShortcutHint id={shortcut} />
      </TooltipContent>
    </Tooltip>
  );
}
