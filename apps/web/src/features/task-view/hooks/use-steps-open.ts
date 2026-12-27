import { useState } from "react";

import { readStepsFolded, writeStepsFolded } from "~/lib/run-steps-storage";

type StepsOpen = {
  open: boolean;
  see: () => void;
  turn: (open: boolean) => void;
};

export function useStepsOpen(taskId: string, openAtFirst: boolean): StepsOpen {
  const [open, setOpen] = useState(false);
  const [read, setRead] = useState(() => ({
    taskId,
    folded: readStepsFolded(taskId),
  }));
  const folded = read.taskId === taskId ? read.folded : readStepsFolded(taskId);
  const show = (next: boolean): void => {
    setOpen(next);
    setRead({ taskId, folded: !next });
  };
  return {
    open: openAtFirst ? !folded : open,
    see: () => {
      show(true);
    },
    turn: (next) => {
      show(next);
      if (openAtFirst) writeStepsFolded(taskId, !next);
    },
  };
}
