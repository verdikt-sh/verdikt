import { Query } from "@nestjs/cqrs";
import type { WorkflowPhaseResponseDto } from "@repo/core/modules/flow/queries/get-workflow-phases/get-workflow-phases.response.dto";

export interface GetWorkflowPhasesProps {
  runId: string;
  seq: number;
}

export class GetWorkflowPhasesQuery extends Query<WorkflowPhaseResponseDto[]> {
  public constructor(public readonly props: GetWorkflowPhasesProps) {
    super();
  }
}
