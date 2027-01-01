import type { DeviceStorageOverview } from "@repo/sdk";

import { useAgentList } from "~/api/agent.queries";
import {
  SettingGroup,
  SettingNote,
} from "~/features/settings/components/setting-group";
import { SettingLine } from "~/features/settings/components/setting-line";
import { StoredSizeText } from "~/features/settings/components/storage/stored-size-text";
import { STORAGE_SETTINGS } from "~/features/settings/lib/storage-settings";
import type { SizeShown } from "~/features/settings/lib/storage-view";
import { agentLabelOf } from "~/lib/agents";

type AgentFolder = DeviceStorageOverview["agents"][number];

function sizeOf({ bytes, isUnread }: AgentFolder): SizeShown {
  return bytes ?? (isUnread ? "unread" : "waiting");
}

export function AgentsKept({ agents }: { agents: readonly AgentFolder[] }) {
  const every = useAgentList();
  const known = agents.flatMap(({ bytes }) => (bytes === null ? [] : [bytes]));
  return (
    <SettingGroup
      setting={STORAGE_SETTINGS["storage-agents"]}
      note={
        <StoredSizeText
          size={
            known.length === 0
              ? "waiting"
              : known.reduce((sum, bytes) => sum + bytes, 0)
          }
        />
      }
    >
      {agents.map((folder) => (
        <SettingLine
          key={folder.agent}
          title={agentLabelOf(every, folder.agent)}
          detail="Also holds what you do outside Verdikt."
        >
          <span className="text-item">
            <StoredSizeText size={sizeOf(folder)} />
          </span>
        </SettingLine>
      ))}
      <SettingNote>
        Not counted above. Each agent has its own rules. Verdikt removes one of
        these files only with a conversation you moved, and only if you turned
        that on.
      </SettingNote>
    </SettingGroup>
  );
}
