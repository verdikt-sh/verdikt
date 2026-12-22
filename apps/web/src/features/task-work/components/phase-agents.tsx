import type { WorkflowPhase } from "@repo/sdk";

import { StatusGlyph } from "~/components/status-glyph";
import { WORKFLOW_STATUS_LOOK } from "~/lib/workflow-status";

type PhaseAgentsProps = { agents: readonly WorkflowPhase["agents"][number][] };

export function PhaseAgents({ agents }: PhaseAgentsProps) {
  return (
    <section
      aria-label="Phase agents"
      className="flex h-header-row shrink-0 items-center gap-3 overflow-x-auto border-b px-4 text-row"
    >
      {agents.length === 0 ? (
        <span className="text-note-muted">No agent yet</span>
      ) : (
        <ul className="flex items-center gap-4">
          {agents.map((agent, index) => {
            const look = WORKFLOW_STATUS_LOOK[agent.status];
            return (
              <li
                key={`${String(index)}-${agent.label}`}
                aria-label={`${agent.label}, ${look.label}`}
                className="flex shrink-0 items-center gap-1.5"
              >
                <span className="flex size-4 items-center justify-center">
                  <StatusGlyph status={look.glyph} />
                </span>
                <span className="truncate">{agent.label}</span>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
