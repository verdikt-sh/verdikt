import { Zap } from "lucide-react";

import { Button } from "~/components/ui/button";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "~/components/ui/tooltip";
import { FAST_MODE } from "~/features/new-task/lib/choices";

type FastModeToggleProps = {
  pressed: boolean;
  onPress: (pressed: boolean) => void;
};

export function FastModeToggle({ pressed, onPress }: FastModeToggleProps) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <Button
          variant="toggle-muted"
          size="prompt-choice"
          aria-pressed={pressed}
          aria-label={FAST_MODE.name}
          onClick={() => {
            onPress(!pressed);
          }}
        >
          <Zap aria-hidden="true" />
          {FAST_MODE.label}
        </Button>
      </TooltipTrigger>
      <TooltipContent side="bottom">{FAST_MODE.hint}</TooltipContent>
    </Tooltip>
  );
}
