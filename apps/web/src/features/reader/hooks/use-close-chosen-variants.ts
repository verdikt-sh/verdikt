import { variantPathOf } from "@repo/sdk/variant-path";
import { useEffect } from "react";

import { useChosenSteps } from "~/api/variant.queries";
import type { PanelActions } from "~/features/reader/hooks/use-panel-actions";
import type { PanelState } from "~/features/reader/hooks/use-panel-state";

export function useCloseChosenVariants(
  { taskId, tabs }: Pick<PanelState, "taskId" | "tabs">,
  { leaveOutAll }: Pick<PanelActions, "leaveOutAll">,
): void {
  const chosen = useChosenSteps(taskId ?? "");
  const over = tabs.filter((tab) => {
    const step = variantPathOf(tab)?.step;
    return step !== undefined && chosen.has(step);
  });
  useEffect(() => {
    if (over.length > 0) leaveOutAll(over);
  }, [over, leaveOutAll]);
}
