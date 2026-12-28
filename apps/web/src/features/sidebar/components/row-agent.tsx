import { useAgentNames } from "~/api/agent.queries";

export function RowAgent({ agent }: { agent: string | null }) {
  return agent === null ? null : <AgentShortName agent={agent} />;
}

function AgentShortName({ agent }: { agent: string }) {
  const nameOf = useAgentNames();
  return (
    <span className="shrink-0 text-row-muted group-data-dim/row:opacity-65">
      · {nameOf(agent)}
    </span>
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
