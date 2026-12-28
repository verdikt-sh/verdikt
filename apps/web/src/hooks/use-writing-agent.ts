import type { Agent } from "@repo/sdk";

import { useAgentLookups, useDefaultAgent } from "~/api/agent.queries";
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
  const byDefault = useDefaultAgent();
  const able = lookups.filter(
    ({ agent, lookup }) => lookup.status !== "missing" && canWrite(agent),
  );
  const ableNamed = (id: string | null | undefined) =>
    able.find(({ agent }) => agent.id === id);
  const kept =
    ableNamed(preferences.data?.agent) ?? ableNamed(byDefault) ?? able[0];
  const found = able.filter(({ lookup }) => lookup.status === "found");
  return {
    agent: kept?.agent ?? null,
    none: lookups.length > 0 && able.length === 0,
    offered: found.length > 1 ? found.map(({ agent }) => agent) : [],
    pick: (picked) => {
      save({ name: "agent", value: picked });
    },
  };
}
