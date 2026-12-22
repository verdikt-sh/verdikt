export type WorkflowStatusResponseDto = "running" | "done" | "stopped";

export interface WorkflowAgentResponseDto {
  label: string;
  status: WorkflowStatusResponseDto;
}

export interface WorkflowPhaseResponseDto {
  index: number;
  title: string;
  status: WorkflowStatusResponseDto;
  agents: WorkflowAgentResponseDto[];
}
