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

export type TaskReading = "on" | "ready" | "paused" | "off";

type TaskStateSwitchProps = {
  reading: TaskReading;
  disabledReason: string | null;
  turns: "on-and-off" | "off-only";
  onTurn: (state: TaskState) => void;
};

const LABELS: Record<TaskReading, string> = {
  on: "On",
  ready: "Ready",
  paused: "Paused",
  off: "Off",
};

const TURNS_ON: Record<Exclude<TaskReading, "on" | "ready">, string> = {
  paused: "Resume",
  off: "Turn on",
};

const TURNS_ON_HINTS: Record<keyof typeof TURNS_ON, string> = {
  paused: "Run launch again, then resume",
  off: "Run launch, then resume",
};

const TURNS_OFF_HINTS: Record<TaskStateSwitchProps["turns"], string> = {
  "on-and-off": "Stop its sessions and run teardown",
  "off-only": "Stop its sessions",
};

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
  if (sessionOn || running === undefined || running === "running") {
    return "on";
  }
  return running === "ready" ? "ready" : "paused";
}

export function TaskStateSwitch({
  reading,
  disabledReason,
  turns,
  onTurn,
}: TaskStateSwitchProps) {
  const on = reading === "on" || reading === "ready";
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
      {(on || turns === "on-and-off") && (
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
              {on ? "Turn off" : TURNS_ON[reading]}
            </Button>
          </TooltipTrigger>
          <TooltipContent>
            {blocked ?? (on ? TURNS_OFF_HINTS[turns] : TURNS_ON_HINTS[reading])}
          </TooltipContent>
        </Tooltip>
      )}
    </span>
  );
}
