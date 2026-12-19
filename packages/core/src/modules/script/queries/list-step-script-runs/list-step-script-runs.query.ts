import { Query } from "@nestjs/cqrs";
import type { ListStepScriptRunsResponseDto } from "@repo/core/modules/script/queries/list-step-script-runs/list-step-script-runs.response.dto";

export interface ListStepScriptRunsProps {
  runId: string;
}

export class ListStepScriptRunsQuery extends Query<ListStepScriptRunsResponseDto> {
  public constructor(public readonly props: ListStepScriptRunsProps) {
    super();
  }
}
