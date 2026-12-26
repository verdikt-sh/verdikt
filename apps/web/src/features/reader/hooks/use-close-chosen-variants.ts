import { variantPathOf } from "@repo/sdk/variant-path";
import { useEffect } from "react";

import { useChosenSteps } from "~/api/variant.queries";
import type { PanelActions } from "~/features/reader/hooks/use-panel-actions";
import type { PanelState } from "~/features/reader/hooks/use-panel-state";
import {
  closedChoicesOf,
  rememberClosedChoices,
} from "~/features/reader/lib/closed-choices";
import { memoryOf } from "~/lib/task-panels";

function isOf(steps: ReadonlySet<string>): (path: string) => boolean {
  return (path) => steps.has(variantPathOf(path)?.step ?? "");
}

export function useCloseChosenVariants(
  { taskId, tabs }: Pick<PanelState, "taskId" | "tabs">,
  { leaveOutAll }: Pick<PanelActions, "leaveOutAll">,
): void {
  const chosen = useChosenSteps(taskId ?? "");
  useEffect(() => {
    if (taskId === null || chosen === null) return;
    const closed = closedChoicesOf(taskId);
    const toClose = new Set([...chosen].filter((one) => !closed.includes(one)));
    if (toClose.size === 0 && closed.every((one) => chosen.has(one))) return;
    const comingBack = new Set(
      (memoryOf(taskId)?.tabs ?? [])
        .filter(({ path }) => !tabs.includes(path))
        .map(({ path }) => variantPathOf(path)?.step),
    );
    rememberClosedChoices(
      taskId,
      [...chosen].filter((one) => !toClose.has(one) || !comingBack.has(one)),
    );
    const over = tabs.filter(isOf(toClose));
    if (over.length > 0) leaveOutAll(over);
  }, [taskId, chosen, tabs, leaveOutAll]);
}
