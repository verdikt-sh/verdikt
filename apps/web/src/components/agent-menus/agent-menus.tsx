import type { Agent, AgentModels, Effort } from "@repo/sdk";
import type { ChoiceChange, StartPreferences } from "@repo/sdk/start-choice";

import { AgentIcon } from "~/components/agent-icon";
import {
  AGENT_LABEL,
  AgentPicker,
} from "~/components/agent-menus/agent-picker";
import {
  type MenusLayout,
  Preference,
  PreferenceMenus,
} from "~/components/agent-menus/preference-menus";
import {
  type Loaded,
  placeholderOf,
  PREFERENCES_LOAD,
  retryOf,
} from "~/lib/loaded";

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

function AgentMenu({ chosen, layout }: Required<AgentMenusProps>) {
  return (
    <Preference label={AGENT_LABEL} layout={layout}>
      {chosen.fixed ? (
        <span className="flex min-w-0 items-center gap-1.5 px-2 text-item">
          <AgentIcon
            path={chosen.agent?.icon ?? null}
            className="size-3.5 shrink-0"
          />
          <span className="truncate">{chosen.agent?.label}</span>
        </span>
      ) : (
        <AgentPicker
          agent={chosen.agent}
          chosen={chosen.id}
          offered={chosen.offered}
          placeholder={placeholderOf(chosen.preferences, PREFERENCES_LOAD)}
          onPick={chosen.pick}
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
