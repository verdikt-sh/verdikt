import type { AutomationAgent, FlowDetail } from "@repo/sdk";
import { useId } from "react";

import { AgentMenus } from "~/components/agent-menus/agent-menus";
import { FlowModelNote } from "~/components/app-shell/flow-model-note";
import {
  Field,
  FieldDescription,
  FieldError,
  FieldLabel,
} from "~/components/ui/field";
import { useAutomationAgent } from "~/features/automations/hooks/use-automation-agent";

type AgentFieldProps = {
  agent: AutomationAgent | null;
  flow: FlowDetail | null;
  onChange: (agent: AutomationAgent) => void;
};

export function AgentField({ agent, flow, onChange }: AgentFieldProps) {
  const own = useId();
  const choice = useAutomationAgent({ agent, onChange });
  const note = flow !== null && (
    <FlowModelNote
      flow={flow}
      played={agent === null ? null : { agent: agent.id, model: agent.model }}
    />
  );
  if (choice === null) {
    return note;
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
      {note}
    </Field>
  );
}
