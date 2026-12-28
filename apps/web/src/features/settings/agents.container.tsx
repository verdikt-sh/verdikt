import type { Agent } from "@repo/sdk";
import { choiceSettingOf, EFFORTS, keptChoiceOf } from "@repo/sdk/start-choice";
import { useQuery } from "@tanstack/react-query";
import { Fragment } from "react";

import { useAgentsWithAccounts } from "~/api/agent-account.queries";
import { useAgentLookups, useInstalledAgents } from "~/api/agent.queries";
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
import {
  SettingGroup,
  SettingNote,
} from "~/features/settings/components/setting-group";
import { SettingChoice } from "~/features/settings/components/setting-line";
import { SpaceAccounts } from "~/features/settings/components/space-accounts";
import { AGENT_SETTINGS } from "~/features/settings/lib/agent-settings";
import { agentCan } from "~/lib/agents";
import { EFFORT_LABELS } from "~/lib/effort";
import {
  agentInstructionQuery,
  sessionAdditionsQuery,
} from "~/lib/host-queries";
import { MESSAGES } from "~/lib/messages";
import { notifySaveRefused } from "~/lib/notify";

const EFFORT_OPTIONS = EFFORTS.map((value) => ({
  value,
  label: EFFORT_LABELS[value],
}));

function DefaultEffort({ agent }: { agent: Agent }) {
  const preferences = usePreferences();
  const savePreference = useSavePreference(notifySaveRefused);
  if (preferences.data === undefined) {
    return null;
  }
  const { data } = preferences;
  const setting = AGENT_SETTINGS["default-effort"];
  return (
    <SettingChoice
      setting={{ ...setting, title: `${setting.title} of ${agent.label}` }}
      detail={
        agent.startsByDefault
          ? `How long ${agent.label} thinks. You can change it for each session.`
          : `How long ${agent.label} thinks with a model you choose. Its Default model follows your ${agent.label} settings.`
      }
      value={keptChoiceOf(data, agent).effort}
      options={EFFORT_OPTIONS}
      onValueChange={(value) => {
        savePreference(
          choiceSettingOf(data, {
            agent,
            change: { name: "effort", value },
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
  const { found } = useInstalledAgents();
  const withModels = found.filter((agent) => agentCan(agent, "models"));
  const withAccounts = useAgentsWithAccounts();
  return (
    <Page>
      <PageHeader title="Agents" />
      {withModels.length > 0 && (
        <SettingGroup title="New sessions">
          {withModels.map((agent) => (
            <DefaultEffort key={agent.id} agent={agent} />
          ))}
        </SettingGroup>
      )}
      <SettingGroup title={AGENT_SETTINGS["installed-agents"].title}>
        {agents.map((looked) => (
          <AgentLine key={looked.agent.id} {...looked} />
        ))}
      </SettingGroup>
      {withAccounts.map((agent) => (
        <Fragment key={agent.id}>
          <AgentAccounts agent={agent} />
          <SpaceAccounts agent={agent} />
        </Fragment>
      ))}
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
