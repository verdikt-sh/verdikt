import type {
  ClaudeModel,
  FlowDefaults as Defaults,
  FlowEdit,
  FlowPermission,
} from "@repo/sdk";
import { ShieldCheck, Sparkles } from "lucide-react";

import { PageSection } from "~/components/app-shell/page";
import { ChoiceMenu } from "~/components/choice-menu";
import {
  type Choice,
  effortChoicesOf,
  modelChoicesOf,
  modelOf,
  olderModelChoicesOf,
  PERMISSION_CHOICES,
} from "~/lib/choices";
import { EFFORT_LABELS } from "~/lib/effort";

const FLOW_PERMISSION_CHOICES: readonly Choice<FlowPermission>[] =
  PERMISSION_CHOICES.map((choice) => ({
    ...choice,
    value: choice.value === "own" ? "default" : choice.value,
  }));

type FlowDefaultsProps = {
  defaults: Defaults;
  models: readonly ClaudeModel[] | undefined;
  onEdit: ((edit: FlowEdit) => void) | null;
};

const DEFAULT_PERMISSIONS = "Default permissions";

function summaryOf(
  defaults: Defaults,
  models: readonly ClaudeModel[] | undefined,
): string {
  const permission =
    defaults.permissions === null || defaults.permissions === "default"
      ? DEFAULT_PERMISSIONS
      : (FLOW_PERMISSION_CHOICES.find(
          (choice) => choice.value === defaults.permissions,
        )?.label ?? DEFAULT_PERMISSIONS);
  return [
    defaults.model === null
      ? null
      : (modelOf(defaults.model, models)?.displayName ?? defaults.model),
    defaults.effort === null ? null : EFFORT_LABELS[defaults.effort],
    permission,
  ]
    .filter((label) => label !== null)
    .join(" · ");
}

export function FlowDefaults({ defaults, models, onEdit }: FlowDefaultsProps) {
  const model =
    defaults.model === null ? null : modelOf(defaults.model, models);
  if (onEdit === null) {
    return (
      <PageSection title="Default for every step">
        <p className="flex items-center gap-1.5 text-item">
          <Sparkles aria-hidden="true" className="size-3.5" />
          {summaryOf(defaults, models)}
        </p>
      </PageSection>
    );
  }
  return (
    <PageSection title="Default for every step">
      <div className="-ml-2 flex flex-wrap items-center gap-1">
        <ChoiceMenu
          label="Model"
          icon={<Sparkles aria-hidden="true" />}
          choices={modelChoicesOf(models)}
          more={{ label: "More models", choices: olderModelChoicesOf(models) }}
          chosen={defaults.model}
          placeholder="Model"
          onChoose={(value) => {
            onEdit({ kind: "setDefaults", defaults: { model: value } });
          }}
        />
        <ChoiceMenu
          label="Effort"
          choices={effortChoicesOf(model, null)}
          chosen={defaults.effort}
          placeholder="Effort"
          onChoose={(value) => {
            onEdit({ kind: "setDefaults", defaults: { effort: value } });
          }}
        />
        <ChoiceMenu
          label="Permissions"
          icon={<ShieldCheck aria-hidden="true" />}
          choices={FLOW_PERMISSION_CHOICES}
          chosen={defaults.permissions}
          placeholder="Permissions"
          onChoose={(value) => {
            onEdit({ kind: "setDefaults", defaults: { permissions: value } });
          }}
        />
      </div>
    </PageSection>
  );
}
