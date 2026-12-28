import type { Agent, AgentModel, FlowDefaults as Defaults } from "@repo/sdk";
import { ShieldCheck, Sparkles } from "lucide-react";

import { PageSection } from "~/components/app-shell/page";
import { modelOf, permissionChoicesOf } from "~/lib/choices";
import { EFFORT_LABELS } from "~/lib/effort";

type FlowDefaultsProps = {
  agent: Agent | null;
  defaults: Defaults;
  models: readonly AgentModel[] | undefined;
};

const DEFAULT_PERMISSIONS = "Default permissions";

function permissionsOf({ defaults, agent }: FlowDefaultsProps): string {
  const kept = defaults.permissions;
  return kept === null || kept === "default"
    ? DEFAULT_PERMISSIONS
    : (permissionChoicesOf(agent).find(({ value }) => value === kept)?.label ??
        DEFAULT_PERMISSIONS);
}

function summaryOf(shown: FlowDefaultsProps): string {
  const { defaults, models } = shown;
  return [
    defaults.model === null
      ? null
      : (modelOf(defaults.model, models)?.displayName ?? defaults.model),
    defaults.effort === null ? null : EFFORT_LABELS[defaults.effort],
    permissionsOf(shown),
  ]
    .filter((label) => label !== null)
    .join(" · ");
}

export function FlowDefaults(shown: FlowDefaultsProps) {
  return (
    <PageSection title="Default for every step">
      <p className="flex items-center gap-1.5 text-item">
        <Sparkles aria-hidden="true" className="size-3.5" />
        {summaryOf(shown)}
      </p>
      {shown.defaults.trustTools && (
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
