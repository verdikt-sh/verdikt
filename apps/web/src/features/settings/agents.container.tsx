import { useQuery } from "@tanstack/react-query";

import { useClaudeCode } from "~/api/claude-code.queries";
import { useSavePreference } from "~/api/preference.mutations";
import { usePreferences } from "~/api/preference.queries";
import { Page, PageHeader } from "~/components/app-shell/page";
import { LoadingIndicator } from "~/components/loading-indicator";
import { AgentFiles } from "~/features/settings/components/agent-files";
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
import { AGENT_SETTINGS } from "~/features/settings/lib/agent-settings";
import { useDefaultEditorName } from "~/hooks/use-open-path";
import { EFFORT_LABELS, EFFORTS } from "~/lib/effort";
import {
  agentInstructionQuery,
  sessionAdditionsQuery,
} from "~/lib/host-queries";
import { MESSAGES } from "~/lib/messages";
import { notifyFailure, notifySaveRefused } from "~/lib/notify";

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
  const editor = useDefaultEditorName() ?? "your editor";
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
      <SettingGroup
        title="Instructions"
        note="what Verdikt tells every agent it starts"
      >
        <CommonText />
        <Additions />
      </SettingGroup>
      <AgentFiles
        onOpenFailed={(error) => {
          notifyFailure(error, {
            code: "UNEXPECTED",
            values: { name: editor },
          });
        }}
      />
    </Page>
  );
}
