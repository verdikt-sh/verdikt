import type { Agent } from "@repo/sdk";

import { useAgentLookups } from "~/api/agent.queries";
import { useSavePreference } from "~/api/preference.mutations";
import { usePreferences } from "~/api/preference.queries";
import { agentCan } from "~/lib/agents";
import { notifySaveRefused } from "~/lib/notify";

export type WritingAgent = {
  agent: Agent | null;
  none: boolean;
  offered: readonly Agent[];
  pick: (agent: string) => void;
};

function canWrite(agent: Agent): boolean {
  return agentCan(agent, "sessions") && agentCan(agent, "command");
}

export function useWritingAgent(): WritingAgent {
  const preferences = usePreferences();
  const save = useSavePreference(notifySaveRefused);
  const lookups = useAgentLookups();
  const able = lookups.filter(
    ({ agent, lookup }) => lookup.status !== "missing" && canWrite(agent),
  );
  const kept = able.find(({ agent }) => agent.id === preferences.data?.agent);
  const found = able.filter(({ lookup }) => lookup.status === "found");
  return {
    agent: (kept ?? able[0])?.agent ?? null,
    none: lookups.length > 0 && able.length === 0,
    offered: found.length > 1 ? found.map(({ agent }) => agent) : [],
    pick: (picked) => {
      save({ name: "agent", value: picked });
    },
  };
}
