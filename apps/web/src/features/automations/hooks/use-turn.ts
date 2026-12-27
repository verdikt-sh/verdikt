import type { Automation } from "@repo/sdk";

import { useTurnAutomation } from "~/api/automation.mutations";
import { notifyFailure } from "~/lib/notify";

export function useTurn(): (
  automation: Pick<Automation, "id" | "name">,
  enabled: boolean,
) => void {
  const turn = useTurnAutomation();
  return ({ id, name }, enabled) => {
    turn.mutateAsync({ id, enabled }).catch((error: unknown) => {
      notifyFailure(error, {
        code: enabled
          ? "AUTOMATION.NOT_TURNED_ON"
          : "AUTOMATION.NOT_TURNED_OFF",
        values: { name },
      });
    });
  };
}
