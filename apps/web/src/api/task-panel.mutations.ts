import type { TaskPanel } from "@repo/sdk/task-panel";
import { useEffect } from "react";

import { orpc } from "~/lib/host";
import {
  markTaskPanelSent,
  onTaskPanelsChange,
  unsentTaskPanels,
} from "~/lib/task-panels";

const SEND_DELAY_MS = 400;

async function send(panel: TaskPanel): Promise<void> {
  try {
    await orpc.taskPanel.keep.call(panel);
    markTaskPanelSent(panel);
  } catch (error) {
    console.error("Verdikt could not keep the panel of a task.", error);
  }
}

function sendUnsent(): void {
  for (const panel of unsentTaskPanels()) void send(panel);
}

export function useKeepTaskPanels(): void {
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | null = null;
    const later = () => {
      if (timer !== null) clearTimeout(timer);
      timer = setTimeout(sendUnsent, SEND_DELAY_MS);
    };
    later();
    const stop = onTaskPanelsChange(later);
    return () => {
      stop();
      if (timer !== null) clearTimeout(timer);
    };
  }, []);
}
