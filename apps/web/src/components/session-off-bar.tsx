import { LoaderCircle, Play } from "lucide-react";

import { TaskStateDot } from "~/components/task-state-dot";
import { Banner } from "~/components/ui/banner";
import { Button } from "~/components/ui/button";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "~/components/ui/tooltip";
import { MESSAGES, messageOf } from "~/lib/messages";

type SessionOffBarProps = {
  code: "SESSION.OFF" | "TASK.OFF";
  resume: string;
  disabledReason: string | null;
  resuming: boolean;
  comingBackFrom: string | null;
  onResume: () => void;
};

export function SessionOffBar({
  code,
  resume,
  disabledReason,
  resuming,
  comingBackFrom,
  onResume,
}: SessionOffBarProps) {
  const blocked = disabledReason !== null || resuming;
  return (
    <Banner
      tone="muted"
      role="status"
      edge="bottom"
      fit="wrap"
      icon={
        comingBackFrom === null ? (
          <TaskStateDot state="off" />
        ) : (
          <LoaderCircle
            aria-hidden="true"
            className="size-3.5 animate-spin text-muted-foreground motion-reduce:animate-pulse!"
          />
        )
      }
      title={
        comingBackFrom === null
          ? MESSAGES[code].text
          : messageOf("SESSION.COMING_BACK", { organisation: comingBackFrom })
              .text
      }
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
