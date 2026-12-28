import type { FlowDetail, PermissionMode } from "@repo/sdk";
import { effortUsedOf, type StartPreferences } from "@repo/sdk/start-choice";
import { AGENT_OWN_MODEL, stepModelOf } from "@repo/sdk/step-model";
import { ShieldCheck } from "lucide-react";

import {
  useAgentLaunchBlocks,
  useAgentList,
  useAgentModels,
  useAgentsNamed,
  useInstalledAgents,
} from "~/api/agent.queries";
import { AgentIcon } from "~/components/agent-icon";
import { PageSection } from "~/components/app-shell/page";
import { useDefaultChoice } from "~/hooks/use-default-choice";
import { agentIn, agentLabelOf } from "~/lib/agents";
import { modelOf, permissionChoicesOf } from "~/lib/choices";
import { EFFORT_LABELS } from "~/lib/effort";
import { MESSAGES } from "~/lib/messages";
import { joined } from "~/lib/step-settings";

type ShownFlow = Pick<FlowDetail, "agents" | "defaults">;

type AgentDefaultsProps = {
  id: string;
  flow: ShownFlow;
  kept: StartPreferences;
  byDefault: string;
  playsUnnamed: boolean;
};

const DEFAULT_MODEL = "Default model";
const DEFAULT_PERMISSIONS = "Default permissions";

function permissionOf(
  { permissions }: FlowDetail["defaults"],
  kept: PermissionMode,
): PermissionMode {
  return permissions === "default" ? "own" : (permissions ?? kept);
}

function AgentDefaults({
  id,
  flow: { defaults },
  kept,
  byDefault,
  playsUnnamed,
}: AgentDefaultsProps) {
  const agents = useAgentList();
  const missing = useAgentLaunchBlocks().of(id) !== null;
  const models = useAgentModels(id).data?.models;
  const agent = agentIn(agents, id);
  const { model } = stepModelOf(
    { agent: id, model: null },
    {
      played: {
        agent: byDefault,
        model: kept.model,
        flowModel: defaults.model,
      },
      agents,
    },
  );
  const row = modelOf(model, models);
  const effort =
    row?.effortLevels.length === 0
      ? null
      : EFFORT_LABELS[effortUsedOf(defaults.effort ?? kept.effort, row)];
  const mode = permissionOf(defaults, kept.permissionMode);
  const permissions =
    mode === "own"
      ? DEFAULT_PERMISSIONS
      : (permissionChoicesOf(agent).find(({ value }) => value === mode)
          ?.label ?? mode);
  return (
    <li className="col-span-3 grid grid-cols-subgrid items-center text-item">
      <span className="flex items-center gap-1.5">
        <AgentIcon path={agent?.icon ?? null} className="size-3.5 shrink-0" />
        {agentLabelOf(agents, id)}
      </span>
      <span className="text-muted-foreground">
        {joined([
          model === AGENT_OWN_MODEL
            ? DEFAULT_MODEL
            : (row?.displayName ?? model),
          effort,
          permissions,
        ])}
      </span>
      {missing ? (
        <span className="text-note-muted">
          {MESSAGES["AGENTS.NOT_ON_THIS_DEVICE"].text}
        </span>
      ) : (
        playsUnnamed && (
          <span className="text-note-muted">
            Plays the steps that name no agent
          </span>
        )
      )}
    </li>
  );
}

export function FlowDefaults({ flow }: { flow: ShownFlow }) {
  const { id: byDefault, kept } = useDefaultChoice();
  const agents = useAgentsNamed()(flow.agents);
  const { found } = useInstalledAgents();
  const { trustTools } = flow.defaults;
  const severalAgents = agents.length > 1 || found.length > 1;
  if ((agents.length === 0 || kept === undefined) && !trustTools) {
    return null;
  }
  return (
    <PageSection title="Default for every step">
      {kept !== undefined && (
        <ul
          aria-label="Default for every step"
          className="grid grid-cols-[auto_auto_minmax(0,1fr)] gap-x-3 gap-y-1.5 empty:hidden"
        >
          {agents.map((id) => (
            <AgentDefaults
              key={id}
              id={id}
              flow={flow}
              kept={kept}
              byDefault={byDefault}
              playsUnnamed={
                severalAgents && id === byDefault && flow.agents.includes(null)
              }
            />
          ))}
        </ul>
      )}
      {trustTools && (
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
