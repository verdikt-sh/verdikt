import { useAutomations } from "~/api/automation.queries";
import { useShownSpace } from "~/hooks/use-current-organisation";
import { occurrenceStamp } from "~/lib/occurrence-title";

export type TaskAutomation = { id: string; name: string; run: string };

export function useTaskAutomation(taskId: string): TaskAutomation | null {
  const { automations } = useAutomations(useShownSpace().current);
  for (const { id, name, runs } of automations ?? []) {
    const run = runs.find(({ task }) => task?.id === taskId);
    if (run !== undefined) {
      return { id, name, run: occurrenceStamp(run) };
    }
  }
  return null;
}
