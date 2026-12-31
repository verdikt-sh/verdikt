import type { AutomationAgent, FlowDetail, PermissionMode } from "@repo/sdk";
import { useId } from "react";

import { AgentMenus } from "~/components/agent-menus/agent-menus";
import { FlowModelNote } from "~/components/app-shell/flow-model-note";
import {
  Field,
  FieldDescription,
  FieldError,
  FieldLabel,
} from "~/components/ui/field";
import { CautionNote } from "~/features/automations/components/caution-note";
import { useAutomationAgent } from "~/features/automations/hooks/use-automation-agent";

type AgentFieldProps = {
  agent: AutomationAgent | null;
  cap: PermissionMode | null;
  flow: FlowDetail | null;
  onChange: (agent: AutomationAgent, cap?: PermissionMode) => void;
};

const WIDER = {
  own: "What the tool finds comes from outside. In Default, your own settings decide what a misled agent can do before it asks you.",
  ask: null,
  "accept-edits":
    "What the tool finds comes from outside. In Accept edits, a misled agent can change files before you see it.",
  auto: "What the tool finds comes from outside. In Auto, a misled agent can act before you see it.",
  "full-access":
    "What the tool finds comes from outside. In Full access, a misled agent can do anything you can, and nothing asks you first.",
} as const satisfies Record<PermissionMode, string | null>;

function CapNote({ cap }: { cap: PermissionMode }) {
  const warning = WIDER[cap];
  return (
    <>
      <FieldDescription scale="note">
        Plays the steps that name no agent. No step gets more permissions than
        this, even when the flow asks for more.
      </FieldDescription>
      {warning !== null && <CautionNote>{warning}</CautionNote>}
    </>
  );
}

export function AgentField({ agent, cap, flow, onChange }: AgentFieldProps) {
  const own = useId();
  const choice = useAutomationAgent({ agent, cap, onChange });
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
      {problem !== null && <FieldError>{problem}</FieldError>}
      {cap !== null && <CapNote cap={cap} />}
      {problem === null && cap === null && (
        <FieldDescription scale="note">
          Plays the steps that name no agent.
        </FieldDescription>
      )}
      {note}
    </Field>
  );
}
