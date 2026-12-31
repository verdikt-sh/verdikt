import type { Automation } from "@repo/sdk";
import { useNavigate } from "@tanstack/react-router";

import { Switch } from "~/components/ui/switch";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "~/components/ui/tooltip";
import { useTurn } from "~/features/automations/hooks/use-turn";
import { troubleOf } from "~/features/automations/lib/trigger-words";
import { isSaved } from "~/lib/automation-cache";
import { pauseNeed, secretsToType } from "~/lib/automation-state";

type AutomationSwitchProps = { automation: Automation };

export function AutomationSwitch({ automation }: AutomationSwitchProps) {
  const turn = useTurn();
  const navigate = useNavigate();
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
  const [secret] = secretsToType(automation);
  return (
    <Switch
      aria-label={name}
      aria-description={troubleOf(automation) ?? undefined}
      checked={enabled}
      disabled={!isSaved(automation)}
      onCheckedChange={(on) => {
        if (secret === undefined) {
          turn(automation, on);
          return;
        }
        void navigate({
          to: "/automations/$automationId/edit",
          params: { automationId: id },
          search: { fill: secret, turnOn: true },
        });
      }}
    />
  );
}
