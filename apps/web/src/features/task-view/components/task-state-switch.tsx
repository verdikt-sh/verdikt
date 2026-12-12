import type { TaskRunning, TaskState } from "@repo/sdk";
import { Play, Power } from "lucide-react";

import { TaskStateDot } from "~/components/task-state-dot";
import { Button } from "~/components/ui/button";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "~/components/ui/tooltip";
import { cn } from "~/lib/cn";

export type TaskReading = "on" | "ready" | "off";

type TaskStateSwitchProps = {
  reading: TaskReading;
  disabledReason: string | null;
  turns: "on-and-off" | "none";
  onTurn: (state: TaskState) => void;
};

const LABELS: Record<TaskReading, string> = {
  on: "On",
  ready: "Ready",
  off: "Off",
};

const TURN_ON_HINT = "Run launch";
const TURN_OFF_HINT = "Stop its sessions and run teardown";

export function readingOf({
  state,
  running,
  sessionOn,
}: {
  state: TaskState;
  running: TaskRunning | undefined;
  sessionOn: boolean;
}): TaskReading {
  if (state === "off") {
    return "off";
  }
  return running === "ready" && !sessionOn ? "ready" : "on";
}

export function TaskStateSwitch({
  reading,
  disabledReason,
  turns,
  onTurn,
}: TaskStateSwitchProps) {
  const on = reading !== "off";
  const blocked = on ? null : disabledReason;
  return (
    <span className="flex items-center gap-2">
      <span
        className={cn(
          "flex items-center gap-1.5",
          reading === "on" && "text-success",
        )}
      >
        <TaskStateDot state={reading === "on" ? "on" : "off"} />
        {LABELS[reading]}
      </span>
      {turns === "on-and-off" && (
        <Tooltip>
          <TooltipTrigger asChild>
            <Button
              size="xs"
              variant="outline"
              aria-disabled={blocked === null ? undefined : true}
              onClick={() => {
                if (blocked === null) {
                  onTurn(on ? "off" : "on");
                }
              }}
            >
              {on ? <Power aria-hidden="true" /> : <Play aria-hidden="true" />}
              {on ? "Turn off" : "Turn on"}
            </Button>
          </TooltipTrigger>
          <TooltipContent>
            {blocked ?? (on ? TURN_OFF_HINT : TURN_ON_HINT)}
          </TooltipContent>
        </Tooltip>
      )}
    </span>
  );
}
