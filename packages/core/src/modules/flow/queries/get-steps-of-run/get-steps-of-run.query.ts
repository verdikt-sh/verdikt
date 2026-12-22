import { Query } from "@nestjs/cqrs";
import type { StepsOfRunResponseDto } from "@repo/core/modules/flow/queries/get-steps-of-run/get-steps-of-run.response.dto";

export interface GetStepsOfRunProps {
  runId: string;
}

export class GetStepsOfRunQuery extends Query<StepsOfRunResponseDto | null> {
  public constructor(public readonly props: GetStepsOfRunProps) {
    super();
  }
}
