import { Injectable } from "@nestjs/common";
import type {
  WorkflowAgent,
  WorkflowJournalLine,
  WorkflowPhase,
  WorkflowPhasesOptions,
  WorkflowStatus,
} from "@repo/core/modules/session/domain/services/workflow-journal/workflow-journal.types";

interface StartedAgent {
  agentId: string;
  label: string;
}

@Injectable()
export class WorkflowJournalDomainService {
  public phasesOf(
    lines: readonly WorkflowJournalLine[],
    { stepRunning }: WorkflowPhasesOptions,
  ): WorkflowPhase[] {
    const phases = new Map<string, StartedAgent[]>();
    const ended = new Set<string>();
    for (const line of lines) {
      if (line.type === "result") {
        ended.add(line.agentId);
      } else {
        const agents = phases.get(line.phase) ?? [];
        phases.set(line.phase, [
          ...agents,
          { agentId: line.agentId, label: line.label },
        ]);
      }
    }
    return [...phases].map(([title, started], index) => {
      const agents = started.map(({ agentId, label }): WorkflowAgent => ({
        label,
        status: ended.has(agentId)
          ? "done"
          : stepRunning
            ? "running"
            : "stopped",
      }));
      return { index, title, status: phaseStatusOf(agents), agents };
    });
  }
}

function phaseStatusOf(agents: readonly WorkflowAgent[]): WorkflowStatus {
  if (agents.some((agent) => agent.status === "running")) {
    return "running";
  }
  return agents.every((agent) => agent.status === "done") ? "done" : "stopped";
}
