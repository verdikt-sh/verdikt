import { Plus } from "lucide-react";

import { ShortcutHint } from "~/components/shortcut-hint";
import { Button } from "~/components/ui/button";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "~/components/ui/tooltip";

const ADD_A_LABEL = "Add a label";

export function AddLabelButton({
  short,
  onAdd,
}: {
  short: boolean;
  onAdd: () => void;
}) {
  return (
    <Tooltip>
      <TooltipTrigger
        asChild
        onFocus={(event) => {
          event.preventDefault();
        }}
      >
        {short ? (
          <Button
            type="button"
            variant="ghost-muted"
            size="icon-xs"
            aria-label={ADD_A_LABEL}
            onClick={onAdd}
          >
            <Plus aria-hidden="true" />
          </Button>
        ) : (
          <Button
            type="button"
            variant="ghost-muted"
            size="prompt-choice"
            onClick={onAdd}
          >
            <Plus aria-hidden="true" />
            {ADD_A_LABEL}
          </Button>
        )}
      </TooltipTrigger>
      <TooltipContent>
        <span>{ADD_A_LABEL}</span>
        <ShortcutHint id="label-task" />
      </TooltipContent>
    </Tooltip>
  );
}
