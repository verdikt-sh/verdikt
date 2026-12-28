import type { AutomationAgent } from "@repo/sdk";
import { useId } from "react";

import { AgentMenus } from "~/components/agent-menus/agent-menus";
import {
  Field,
  FieldDescription,
  FieldError,
  FieldLabel,
} from "~/components/ui/field";
import { useAutomationAgent } from "~/features/automations/hooks/use-automation-agent";

type AgentFieldProps = {
  agent: AutomationAgent | null;
  onChange: (agent: AutomationAgent) => void;
};

export function AgentField({ agent, onChange }: AgentFieldProps) {
  const own = useId();
  const choice = useAutomationAgent({ agent, onChange });
  if (choice === null) {
    return null;
  }
  const { chosen, problem } = choice;
  return (
    <Field data-invalid={problem === null ? undefined : true}>
      <FieldLabel id={own} asChild>
        <span>Runs with</span>
      </FieldLabel>
      <div
        role="group"
        aria-labelledby={own}
        className="-ml-2 flex flex-wrap items-center gap-1"
      >
        <AgentMenus chosen={chosen} />
      </div>
      {problem === null ? (
        <FieldDescription scale="note">
          Plays the steps that name no agent.
        </FieldDescription>
      ) : (
        <FieldError>{problem}</FieldError>
      )}
    </Field>
  );
}
