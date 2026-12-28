import type { Agent, AgentModel, Effort } from "@repo/sdk";
import { effortUsedOf, type StartPreferences } from "@repo/sdk/start-choice";
import { ShieldCheck, Sparkles } from "lucide-react";
import type { ReactNode } from "react";

import { ChoiceMenu } from "~/components/choice-menu";
import { FastModeToggle } from "~/features/new-task/components/fast-mode-toggle";
import { SettingRow } from "~/features/new-task/components/setting-row";
import type { MenuExtra } from "~/features/new-task/lib/composer";
import type { ChoiceChange } from "~/lib/agent-choices";
import {
  effortChoicesOf,
  FAST_MODE,
  modelChoicesOf,
  modelOf,
  olderModelChoicesOf,
  permissionChoicesOf,
} from "~/lib/choices";

const MORE_MODELS = "More models";

export type MenusLayout = "inline" | "rows";

type PreferenceMenusProps = {
  agent: Agent | null;
  preferences: StartPreferences | null;
  effort: Effort | null;
  onEffort: (effort: Effort) => void;
  models: readonly AgentModel[] | undefined;
  placeholder: string;
  extras: readonly MenuExtra[];
  modelExtras: readonly MenuExtra[];
  onChoose: (choice: ChoiceChange) => void;
  layout?: MenusLayout;
};

export function Preference({
  label,
  layout,
  children,
}: {
  label: string;
  layout: MenusLayout;
  children: ReactNode;
}) {
  return layout === "inline" ? (
    children
  ) : (
    <SettingRow label={label}>{children}</SettingRow>
  );
}

export function PreferenceMenus({
  agent,
  preferences,
  effort,
  onEffort,
  models,
  placeholder,
  extras,
  modelExtras,
  onChoose,
  layout = "inline",
}: PreferenceMenusProps) {
  const offered = { models, agent };
  const permissions = permissionChoicesOf(agent);
  const model =
    preferences === null ? null : modelOf(preferences.model, models);
  const efforts = effortChoicesOf(model, preferences?.effort ?? null);
  return (
    <>
      <Preference label="Model" layout={layout}>
        <ChoiceMenu
          label="Model"
          icon={<Sparkles aria-hidden="true" />}
          choices={modelChoicesOf(offered)}
          more={{ label: MORE_MODELS, choices: olderModelChoicesOf(offered) }}
          chosen={preferences?.model ?? null}
          placeholder={placeholder}
          extras={[...extras, ...modelExtras]}
          onChoose={(value) => {
            onChoose({ name: "model", value });
          }}
        />
      </Preference>
      {efforts.length > 0 ? (
        <Preference label="Effort" layout={layout}>
          <ChoiceMenu
            label="Effort"
            choices={efforts}
            chosen={
              preferences === null
                ? null
                : effortUsedOf(effort ?? preferences.effort, model)
            }
            placeholder={placeholder}
            extras={extras}
            onChoose={onEffort}
          />
        </Preference>
      ) : null}
      {preferences !== null && model?.supportsFastMode === true ? (
        <Preference label={FAST_MODE.name} layout={layout}>
          <FastModeToggle
            pressed={preferences.fastMode}
            onPress={(value) => {
              onChoose({ name: "fastMode", value });
            }}
          />
        </Preference>
      ) : null}
      <Preference label="Permissions" layout={layout}>
        <ChoiceMenu
          label="Permissions"
          icon={<ShieldCheck aria-hidden="true" />}
          choices={permissions}
          chosen={preferences?.permissionMode ?? null}
          placeholder={placeholder}
          extras={extras}
          onChoose={(value) => {
            onChoose({ name: "permissionMode", value });
          }}
        />
      </Preference>
    </>
  );
}
