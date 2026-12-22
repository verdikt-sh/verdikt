export type WorkflowJournalLine =
  | { type: "started"; agentId: string; label: string; phase: string }
  | { type: "result"; agentId: string };

export type WorkflowStatus = "running" | "done" | "stopped";

export interface WorkflowAgent {
  label: string;
  status: WorkflowStatus;
}

export interface WorkflowPhase {
  index: number;
  title: string;
  status: WorkflowStatus;
  agents: WorkflowAgent[];
}

export interface WorkflowPhasesOptions {
  stepRunning: boolean;
}
