import type { Automation } from "@repo/sdk";

import { useTurnAutomation } from "~/api/automation.mutations";
import { Switch } from "~/components/ui/switch";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "~/components/ui/tooltip";
import { isSaved } from "~/lib/automation-cache";
import { pauseNeed } from "~/lib/automation-state";
import { notifyFailure } from "~/lib/notify";

type AutomationSwitchProps = { automation: Automation };

export function AutomationSwitch({ automation }: AutomationSwitchProps) {
  const turn = useTurnAutomation();
  const { id, name, enabled, pause } = automation;
  if (enabled && pause !== null) {
    const need = pauseNeed({ ...automation, pause });
    return (
      <Tooltip>
        <TooltipTrigger asChild>
          <span className="flex">
            <Switch
              aria-label={name}
              aria-description={`Paused: ${need}`}
              aria-disabled
              checked={false}
            />
          </span>
        </TooltipTrigger>
        <TooltipContent>Paused: {need}</TooltipContent>
      </Tooltip>
    );
  }
  return (
    <Switch
      aria-label={name}
      checked={enabled}
      disabled={!isSaved(automation)}
      onCheckedChange={(on) => {
        turn.mutate(
          { id, enabled: on },
          {
            onError: (error) => {
              notifyFailure(error, {
                code: on
                  ? "AUTOMATION.NOT_TURNED_ON"
                  : "AUTOMATION.NOT_TURNED_OFF",
                values: { name },
              });
            },
          },
        );
      }}
    />
  );
}
