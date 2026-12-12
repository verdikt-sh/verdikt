import type { TurnTaskInput } from "@repo/sdk";

import { useTurnTask } from "~/api/task.mutations";
import { notify, notifySaveRefused } from "~/lib/notify";

export function useTurnTaskWithNotice(): (turn: TurnTaskInput) => void {
  const turnTask = useTurnTask();
  return (turn) => {
    notify(turn.state === "off" ? "TASK.TURNED_OFF" : "TASK.TURNING_ON");
    turnTask.mutate(turn, {
      onError: (error) => {
        notifySaveRefused(error);
      },
    });
  };
}
