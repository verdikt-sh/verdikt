import { useRouter } from "@tanstack/react-router";
import { ChevronLeft, ChevronRight } from "lucide-react";

import { ShortcutHint } from "~/components/shortcut-hint";
import { Button } from "~/components/ui/button";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "~/components/ui/tooltip";
import { useHistoryReach } from "~/hooks/use-history-reach";

const DIRECTIONS = [
  { id: "back", label: "Back", icon: ChevronLeft },
  { id: "forward", label: "Forward", icon: ChevronRight },
] as const;

export function HistoryButtons() {
  const { history } = useRouter();
  const reach = useHistoryReach();
  return (
    <div className="app-no-drag flex shrink-0 items-center">
      {DIRECTIONS.map(({ id, label, icon: Icon }) => (
        <Tooltip key={id}>
          <TooltipTrigger asChild>
            <Button
              variant="ghost-muted"
              size="icon-sm"
              aria-label={label}
              disabled={!reach[id]}
              onClick={() => {
                history[id]();
              }}
            >
              <Icon aria-hidden="true" />
            </Button>
          </TooltipTrigger>
          <TooltipContent>
            <span>{label}</span>
            <ShortcutHint id={id} />
          </TooltipContent>
        </Tooltip>
      ))}
    </div>
  );
}
