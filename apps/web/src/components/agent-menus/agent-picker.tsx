import type { Agent } from "@repo/sdk";

import { AgentIcon } from "~/components/agent-icon";
import { ChoiceMenu } from "~/components/choice-menu";
import type { Choice } from "~/lib/choices";
import { MESSAGES } from "~/lib/messages";

export const AGENT_LABEL = "Agent";

type AgentPickerProps = {
  agent: Agent | null;
  chosen: string;
  offered: readonly Agent[];
  placeholder: string;
  onPick: (agent: string) => void;
};

function choiceOf({ id, label, icon }: Agent): Choice<string> {
  return {
    value: id,
    label,
    icon: <AgentIcon path={icon} />,
    description: null,
  };
}

function choicesOf(
  offered: readonly Agent[],
  agent: Agent | null,
): Choice<string>[] {
  const listed = offered.map(choiceOf);
  return agent === null || offered.includes(agent)
    ? listed
    : [
        ...listed,
        {
          ...choiceOf(agent),
          description: MESSAGES["AGENTS.CANNOT_START"].text,
        },
      ];
}

export function AgentPicker({
  agent,
  chosen,
  offered,
  placeholder,
  onPick,
}: AgentPickerProps) {
  return (
    <ChoiceMenu
      label={AGENT_LABEL}
      icon={
        <AgentIcon path={agent?.icon ?? null} className="size-3.5 shrink-0" />
      }
      choices={choicesOf(offered, agent)}
      chosen={chosen}
      placeholder={placeholder}
      onChoose={onPick}
    />
  );
}
