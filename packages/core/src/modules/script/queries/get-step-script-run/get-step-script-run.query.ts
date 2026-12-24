import { Query } from "@nestjs/cqrs";
import type { GetStepScriptRunResponseDto } from "@repo/core/modules/script/queries/get-step-script-run/get-step-script-run.response.dto";

export interface GetStepScriptRunProps {
  runId: string;
  seq: number;
  attempt: number | null;
}

export class GetStepScriptRunQuery extends Query<GetStepScriptRunResponseDto | null> {
  public constructor(public readonly props: GetStepScriptRunProps) {
    super();
  }
}
