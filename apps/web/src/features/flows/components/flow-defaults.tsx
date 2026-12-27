import type {
  ClaudeModel,
  FlowDefaults as Defaults,
  FlowPermission,
} from "@repo/sdk";
import { ShieldCheck, Sparkles } from "lucide-react";

import { PageSection } from "~/components/app-shell/page";
import { type Choice, modelOf, PERMISSION_CHOICES } from "~/lib/choices";
import { EFFORT_LABELS } from "~/lib/effort";

const FLOW_PERMISSION_CHOICES: readonly Choice<FlowPermission>[] =
  PERMISSION_CHOICES.map((choice) => ({
    ...choice,
    value: choice.value === "own" ? "default" : choice.value,
  }));

type FlowDefaultsProps = {
  defaults: Defaults;
  models: readonly ClaudeModel[] | undefined;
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

export function FlowDefaults({ defaults, models }: FlowDefaultsProps) {
  return (
    <PageSection title="Default for every step">
      <p className="flex items-center gap-1.5 text-item">
        <Sparkles aria-hidden="true" className="size-3.5" />
        {summaryOf(defaults, models)}
      </p>
      {defaults.trustTools && (
        <p className="mt-1.5 flex items-center gap-1.5 text-item">
          <ShieldCheck aria-hidden="true" className="size-3.5" />
          Trusts its tools
          <span className="text-note-muted">
            New and changed ones run without asking you
          </span>
        </p>
      )}
    </PageSection>
  );
}
