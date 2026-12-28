import { EFFORTS } from "@repo/sdk/start-choice";
import { useQuery } from "@tanstack/react-query";

import { useAgentLookups } from "~/api/agent.queries";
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

function DefaultEffort() {
  const preferences = usePreferences();
  const savePreference = useSavePreference(notifySaveRefused);
  if (preferences.data === undefined) {
    return null;
  }
  return (
    <SettingChoice
      setting={AGENT_SETTINGS["default-effort"]}
      detail="How long the agent thinks. You can change it for each session."
      value={preferences.data.effort}
      options={EFFORT_OPTIONS}
      onValueChange={(value) => {
        savePreference({ name: "effort", value });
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
  return (
    <Page>
      <PageHeader title="Agents" />
      <SettingGroup title="New sessions">
        <DefaultEffort />
        {agents.map((agent) => (
          <AgentLine key={agent.agent.id} {...agent} />
        ))}
      </SettingGroup>
      <AgentAccounts />
      <SpaceAccounts />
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
