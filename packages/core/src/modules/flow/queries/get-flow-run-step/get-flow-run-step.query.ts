import { Query } from "@nestjs/cqrs";
import type { FlowRunStepResponseDto } from "@repo/core/modules/flow/queries/get-flow-run-step/get-flow-run-step.response.dto";

export interface GetFlowRunStepProps {
  runId: string;
  seq: number;
}

export class GetFlowRunStepQuery extends Query<FlowRunStepResponseDto | null> {
  public constructor(public readonly props: GetFlowRunStepProps) {
    super();
  }
}
