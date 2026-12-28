export const FLOW_STEP_START_REPOSITORY = Symbol("FLOW_STEP_START_REPOSITORY");

export interface ReceivedFlowStepStart {
  id: string;
  at: Date;
  flow: string;
  flowLevel: string;
  run: string;
  task: string;
  step: number;
  steps: number;
  repo: string | null;
}

export interface KeptStepStarts {
  organizationId: string;
  memberId: string;
  starts: readonly ReceivedFlowStepStart[];
  at: Date;
}

export interface FlowStepStartRepositoryPort {
  insertMany(kept: KeptStepStarts): Promise<number>;
}
