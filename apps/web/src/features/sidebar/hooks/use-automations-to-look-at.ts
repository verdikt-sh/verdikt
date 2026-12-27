import { useAutomations } from "~/api/automation.queries";
import { useShownSpace } from "~/hooks/use-current-organisation";
import { needsUser } from "~/lib/automation-state";

export function useAutomationsToLookAt(): number {
  const { automations } = useAutomations(useShownSpace().current);
  return automations?.filter(needsUser).length ?? 0;
}
