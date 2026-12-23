import type {
  ClaudeModel,
  Effort,
  Preferences,
  SetPreferenceInput,
} from "@repo/sdk";
import { ShieldCheck, Sparkles } from "lucide-react";
import type { ReactNode } from "react";

import { ChoiceMenu } from "~/components/choice-menu";
import { FastModeToggle } from "~/features/new-task/components/fast-mode-toggle";
import type { MenuExtra } from "~/features/new-task/lib/composer";
import {
  effortChoicesOf,
  effortUsedOf,
  FAST_MODE,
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
  layout?: "inline" | "rows";
};

function Preference({
  label,
  layout,
  children,
}: {
  label: string;
  layout: "inline" | "rows";
  children: ReactNode;
}) {
  return layout === "inline" ? (
    children
  ) : (
    <div className="flex h-11 items-center justify-between gap-3">
      <span title={label} className="min-w-0 truncate text-note-muted">
        {label}
      </span>
      {children}
    </div>
  );
}

export function PreferenceMenus({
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
  const model =
    preferences === null ? null : modelOf(preferences.model, models);
  const efforts = effortChoicesOf(model, preferences?.effort ?? null);
  return (
    <>
      <Preference label="Model" layout={layout}>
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
          choices={PERMISSION_CHOICES}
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
