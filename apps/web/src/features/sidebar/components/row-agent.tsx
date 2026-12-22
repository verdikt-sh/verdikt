import type { AgentLabel } from "~/lib/agent";

export function RowAgent({ agent }: { agent: AgentLabel | null }) {
  return agent === null ? null : (
    <span className="shrink-0 text-row-muted group-data-dim/row:opacity-65">
      · {agent}
    </span>
  );
}
