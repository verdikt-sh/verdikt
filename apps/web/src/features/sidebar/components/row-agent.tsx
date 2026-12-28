import type { Agent } from "@repo/sdk";

import { useAgentNames, useAgentOf } from "~/api/agent.queries";
import { AgentMark } from "~/components/agent-mark";

export function RowAgent({ agent }: { agent: string | null }) {
  const agentOf = useAgentOf();
  return <RowMark mark={agent === null ? null : (agentOf(agent) ?? null)} />;
}

export function RowMark({ mark }: { mark: Agent | null }) {
  return (
    <AgentMark
      mark={mark}
      name="hidden"
      className="ml-auto text-muted-foreground group-data-dim/row:opacity-65"
    />
  );
}

export function useRowName({
  label,
  agent,
}: {
  label: string;
  agent: string | null;
}): string {
  const nameOf = useAgentNames();
  return agent === null ? label : `${label} · ${nameOf(agent)}`;
}
