import { EFFORTS } from "@repo/sdk/start-choice";
import { useQuery } from "@tanstack/react-query";

import { useClaudeCode } from "~/api/claude-code.queries";
import { useSavePreference } from "~/api/preference.mutations";
import { usePreferences } from "~/api/preference.queries";
import { Page, PageHeader } from "~/components/app-shell/page";
import { LoadingIndicator } from "~/components/loading-indicator";
import { ClaudeAccounts } from "~/features/settings/components/claude-accounts";
import { ClaudeCodeLine } from "~/features/settings/components/claude-code-line";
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
      detail="How long Claude thinks. You can change it for each session."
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
  const claudeCode = useClaudeCode();
  return (
    <Page>
      <PageHeader title="Agents" />
      <SettingGroup title="New sessions">
        <DefaultEffort />
        <ClaudeCodeLine
          claudeCode={claudeCode.lookup}
          onCheckAgain={claudeCode.checkAgain}
        />
      </SettingGroup>
      <ClaudeAccounts />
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
