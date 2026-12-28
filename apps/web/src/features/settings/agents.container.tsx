import type { Agent } from "@repo/sdk";
import {
  choiceSettingOf,
  effortAmong,
  keptChoiceOf,
} from "@repo/sdk/start-choice";
import { useQuery } from "@tanstack/react-query";

import {
  useAccountsSaySignIn,
  useAgentsWithAccounts,
  useSignedOutAccountsReadAgain,
} from "~/api/agent-account.queries";
import { useLookForMissingAgents } from "~/api/agent.mutations";
import {
  useAgentLookups,
  useAgentModels,
  useDefaultAgent,
  useInstalledAgents,
} from "~/api/agent.queries";
import { useSavePreference } from "~/api/preference.mutations";
import { usePreferences } from "~/api/preference.queries";
import { Page, PageHeader } from "~/components/app-shell/page";
import { LoadingIndicator } from "~/components/loading-indicator";
import { AgentAccounts } from "~/features/settings/components/agent-accounts";
import { AgentLine } from "~/features/settings/components/agent-line";
import {
  AdditionLines,
  CommonTextLine,
} from "~/features/settings/components/instruction-lines";
import { MissingAgents } from "~/features/settings/components/missing-agents";
import {
  SettingGroup,
  SettingNote,
} from "~/features/settings/components/setting-group";
import { SettingChoice } from "~/features/settings/components/setting-line";
import { SpaceAccounts } from "~/features/settings/components/space-accounts";
import { AGENT_SETTINGS } from "~/features/settings/lib/agent-settings";
import { agentCan } from "~/lib/agents";
import { effortLevelsAmong } from "~/lib/choices";
import { EFFORT_LABELS } from "~/lib/effort";
import {
  agentInstructionQuery,
  sessionAdditionsQuery,
} from "~/lib/host-queries";
import { MESSAGES } from "~/lib/messages";
import { notifySaveRefused } from "~/lib/notify";

function DefaultAgent({ agents }: { agents: readonly Agent[] }) {
  const savePreference = useSavePreference(notifySaveRefused);
  return (
    <SettingChoice
      setting={AGENT_SETTINGS["default-agent"]}
      detail="Plays every step, automation and command that names no agent."
      value={useDefaultAgent()}
      options={agents.map(({ id, shortLabel }) => ({
        value: id,
        label: shortLabel,
      }))}
      onValueChange={(value) => {
        savePreference({ name: "defaultAgent", value });
      }}
    />
  );
}

function DefaultEffort({ agent }: { agent: Agent }) {
  const preferences = usePreferences();
  const models = useAgentModels(agent.id).data?.models;
  const savePreference = useSavePreference(notifySaveRefused);
  if (preferences.data === undefined || models === undefined) {
    return null;
  }
  const { data } = preferences;
  const levels = effortLevelsAmong(models);
  const value = effortAmong(keptChoiceOf(data, agent).effort, levels);
  if (value === null) {
    return null;
  }
  const setting = AGENT_SETTINGS["default-effort"];
  return (
    <SettingChoice
      setting={{ ...setting, title: `${setting.title} of ${agent.label}` }}
      detail={
        agent.ownPreferences
          ? "You can change it for each session."
          : `For a model you choose. Its Default model follows your ${agent.label} settings.`
      }
      value={value}
      options={levels.map((level) => ({
        value: level,
        label: EFFORT_LABELS[level],
      }))}
      onValueChange={(effort) => {
        savePreference(
          choiceSettingOf(data, {
            agent,
            change: { name: "effort", value: effort },
          }),
        );
      }}
    />
  );
}

function CommonText() {
  const instruction = useQuery(agentInstructionQuery());
  if (instruction.isPending) {
    return <LoadingIndicator />;
  }
  if (instruction.isError) {
    return (
      <SettingNote>{MESSAGES["AGENT_INSTRUCTION.NOT_LOADED"].text}</SettingNote>
    );
  }
  return (
    <CommonTextLine
      text={instruction.data.text}
      lines={instruction.data.lines}
    />
  );
}

function Additions() {
  const additions = useQuery(sessionAdditionsQuery());
  if (additions.isPending) {
    return <LoadingIndicator />;
  }
  if (additions.isError) {
    return (
      <SettingNote>{MESSAGES["SESSION_ADDITIONS.NOT_LOADED"].text}</SettingNote>
    );
  }
  return <AdditionLines additions={additions.data.additions} />;
}

export function AgentsContainer() {
  const agents = useAgentLookups();
  const { found, missing } = useInstalledAgents();
  const look = useLookForMissingAgents();
  const shown = agents.filter(({ lookup }) => lookup.status !== "missing");
  const withAccounts = useAgentsWithAccounts();
  const accountsSaySignIn = useAccountsSaySignIn();
  useSignedOutAccountsReadAgain();
  return (
    <Page>
      <PageHeader title="Agents" />
      <SettingGroup title={AGENT_SETTINGS["installed-agents"].title}>
        {found.length > 1 && <DefaultAgent agents={found} />}
        {shown.map((looked) => (
          <div key={looked.agent.id}>
            <AgentLine
              {...looked}
              saysSignIn={!accountsSaySignIn(looked.agent)}
            />
            {looked.lookup.status === "found" &&
              agentCan(looked.agent, "models") && (
                <DefaultEffort agent={looked.agent} />
              )}
          </div>
        ))}
        {agents.length > 0 && shown.length === 0 && (
          <SettingNote>{MESSAGES["AGENTS.NOT_FOUND"].text}</SettingNote>
        )}
      </SettingGroup>
      {missing.length > 0 && (
        <MissingAgents
          agents={missing}
          looking={look.isPending}
          onCheckAgain={() => {
            look.mutate();
          }}
        />
      )}
      {withAccounts.length > 0 && (
        <>
          <AgentAccounts agents={withAccounts} />
          <SpaceAccounts agents={withAccounts} />
        </>
      )}
      <SettingGroup
        title="Instructions"
        note="what Verdikt tells every agent it starts"
      >
        <CommonText />
        <Additions />
      </SettingGroup>
    </Page>
  );
}
