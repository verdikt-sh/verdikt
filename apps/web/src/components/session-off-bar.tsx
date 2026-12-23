import { Play } from "lucide-react";

import { TaskStateDot } from "~/components/task-state-dot";
import { Banner } from "~/components/ui/banner";
import { Button } from "~/components/ui/button";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "~/components/ui/tooltip";
import { MESSAGES } from "~/lib/messages";

type SessionOffBarProps = {
  code: "SESSION.OFF" | "TASK.OFF";
  resume: string;
  disabledReason: string | null;
  resuming: boolean;
  onResume: () => void;
};

export function SessionOffBar({
  code,
  resume,
  disabledReason,
  resuming,
  onResume,
}: SessionOffBarProps) {
  const blocked = disabledReason !== null || resuming;
  return (
    <Banner
      tone="muted"
      role="status"
      edge="bottom"
      fit="wrap"
      icon={<TaskStateDot state="off" />}
      title={MESSAGES[code].text}
      aside={
        <Tooltip>
          <TooltipTrigger asChild>
            <Button
              size="sm"
              variant="outline"
              aria-disabled={blocked ? true : undefined}
              onClick={() => {
                if (!blocked) {
                  onResume();
                }
              }}
            >
              <Play aria-hidden="true" />
              Resume
            </Button>
          </TooltipTrigger>
          <TooltipContent>{disabledReason ?? resume}</TooltipContent>
        </Tooltip>
      }
    />
  );
}
