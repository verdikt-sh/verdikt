import type { Agent, AgentModels, Effort } from "@repo/sdk";
import type { ChoiceChange, StartPreferences } from "@repo/sdk/start-choice";

import { AgentIcon } from "~/components/agent-icon";
import {
  type MenusLayout,
  Preference,
  PreferenceMenus,
} from "~/components/agent-menus/preference-menus";
import { ChoiceMenu } from "~/components/choice-menu";
import type { Choice } from "~/lib/choices";
import {
  type Loaded,
  placeholderOf,
  PREFERENCES_LOAD,
  retryOf,
} from "~/lib/loaded";
import { MESSAGES } from "~/lib/messages";

const LABEL = "Agent";

export type ChosenInMenus = {
  id: string;
  agent: Agent | null;
  offered: readonly Agent[];
  fixed: boolean;
  kept: StartPreferences | null;
  effort: Effort | null;
  preferences: Loaded;
  models: Loaded & { data: AgentModels | undefined };
  pick: (agent: string) => void;
  change: (change: ChoiceChange) => void;
  chooseEffort: (effort: Effort) => void;
};

type AgentMenusProps = { chosen: ChosenInMenus; layout?: MenusLayout };

function choiceOf({ id, label, icon }: Agent): Choice<string> {
  return {
    value: id,
    label,
    icon: <AgentIcon path={icon} />,
    description: null,
  };
}

function choicesOf({ offered, agent }: ChosenInMenus): Choice<string>[] {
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
