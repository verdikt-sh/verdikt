import type {
  ClaudeModel,
  Effort,
  Preferences,
  SetPreferenceInput,
} from "@repo/sdk";
import { ShieldCheck, Sparkles } from "lucide-react";

import { ChoiceMenu } from "~/components/choice-menu";
import { FastModeToggle } from "~/features/new-task/components/fast-mode-toggle";
import type { MenuExtra } from "~/features/new-task/lib/composer";
import {
  effortChoicesOf,
  effortUsedOf,
  modelChoicesOf,
  modelOf,
  olderModelChoicesOf,
  PERMISSION_CHOICES,
} from "~/lib/choices";

const MORE_MODELS = "More models";

type PreferenceMenusProps = {
  preferences: Preferences | null;
  effort: Effort | null;
  onEffort: (effort: Effort) => void;
  models: readonly ClaudeModel[] | undefined;
  placeholder: string;
  extras: readonly MenuExtra[];
  modelExtras: readonly MenuExtra[];
  onChoose: (choice: SetPreferenceInput) => void;
};

export function PreferenceMenus({
  preferences,
  effort,
  onEffort,
  models,
  placeholder,
  extras,
  modelExtras,
  onChoose,
}: PreferenceMenusProps) {
  const model =
    preferences === null ? null : modelOf(preferences.model, models);
  const efforts = effortChoicesOf(model, preferences?.effort ?? null);
  return (
    <>
      <ChoiceMenu
        label="Model"
        icon={<Sparkles aria-hidden="true" />}
        choices={modelChoicesOf(models)}
        more={{ label: MORE_MODELS, choices: olderModelChoicesOf(models) }}
        chosen={preferences?.model ?? null}
        placeholder={placeholder}
        extras={[...extras, ...modelExtras]}
        onChoose={(value) => {
          onChoose({ name: "model", value });
        }}
      />
      {efforts.length > 0 ? (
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
      ) : null}
      {preferences !== null && model?.supportsFastMode === true ? (
        <FastModeToggle
          pressed={preferences.fastMode}
          onPress={(value) => {
            onChoose({ name: "fastMode", value });
          }}
        />
      ) : null}
      <ChoiceMenu
        label="Permissions"
        icon={<ShieldCheck aria-hidden="true" />}
        choices={PERMISSION_CHOICES}
        chosen={preferences?.permissionMode ?? null}
        placeholder={placeholder}
        extras={extras}
        onChoose={(value) => {
          onChoose({ name: "permissionMode", value });
        }}
      />
    </>
  );
}
