import type { Agent } from "@repo/sdk";

import { AgentIcon } from "~/components/agent-icon";
import { ChoiceMenu } from "~/components/choice-menu";
import {
  type MenusLayout,
  Preference,
  PreferenceMenus,
} from "~/features/new-task/components/preference-menus";
import type { ChosenAgent } from "~/features/new-task/hooks/use-agent-choice";
import {
  placeholderOf,
  PREFERENCES_LOAD,
  retryOf,
} from "~/features/new-task/lib/composer";
import type { Choice } from "~/lib/choices";
import { MESSAGES } from "~/lib/messages";

const LABEL = "Agent";

type AgentMenusProps = { chosen: ChosenAgent; layout?: MenusLayout };

function choiceOf({ id, label, icon }: Agent): Choice<string> {
  return {
    value: id,
    label,
    icon: <AgentIcon path={icon} />,
    description: null,
  };
}

function choicesOf({ offered, agent }: ChosenAgent): Choice<string>[] {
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

function AgentMenu({ chosen, layout }: Required<AgentMenusProps>) {
  const icon = (
    <AgentIcon
      path={chosen.agent?.icon ?? null}
      className="size-3.5 shrink-0"
    />
  );
  return (
    <Preference label={LABEL} layout={layout}>
      {chosen.fixed ? (
        <span className="flex min-w-0 items-center gap-1.5 px-2 text-item">
          {icon}
          <span className="truncate">{chosen.agent?.label}</span>
        </span>
      ) : (
        <ChoiceMenu
          label={LABEL}
          icon={icon}
          choices={choicesOf(chosen)}
          chosen={chosen.id}
          placeholder={placeholderOf(chosen.preferences, PREFERENCES_LOAD)}
          onChoose={chosen.pick}
        />
      )}
    </Preference>
  );
}

export function AgentMenus({ chosen, layout = "inline" }: AgentMenusProps) {
  const { preferences, models } = chosen;
  return (
    <>
      {chosen.offered.length > 0 && (
        <AgentMenu chosen={chosen} layout={layout} />
      )}
      <PreferenceMenus
        agent={chosen.agent}
        layout={layout}
        preferences={chosen.kept}
        effort={chosen.effort}
        onEffort={chosen.chooseEffort}
        models={models.data?.models}
        placeholder={placeholderOf(preferences, PREFERENCES_LOAD)}
        extras={retryOf(preferences, PREFERENCES_LOAD.failed)}
        modelExtras={retryOf(models, "MODELS.NOT_LOADED")}
        onChoose={chosen.change}
      />
    </>
  );
}
