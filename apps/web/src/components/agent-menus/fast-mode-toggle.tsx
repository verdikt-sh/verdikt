import { Zap } from "lucide-react";

import { Button } from "~/components/ui/button";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "~/components/ui/tooltip";

type FastModeToggleProps = {
  name: string;
  hint: string;
  pressed: boolean;
  onPress: (pressed: boolean) => void;
};

export function FastModeToggle({
  name,
  hint,
  pressed,
  onPress,
}: FastModeToggleProps) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <Button
          variant="toggle-muted"
          size="prompt-choice"
          aria-pressed={pressed}
          aria-label={name}
          onClick={() => {
            onPress(!pressed);
          }}
        >
          <Zap aria-hidden="true" />
          Fast
        </Button>
      </TooltipTrigger>
      <TooltipContent side="bottom">{hint}</TooltipContent>
    </Tooltip>
  );
}
