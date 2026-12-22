import { Injectable } from "@nestjs/common";
import { type IQueryHandler, QueryHandler } from "@nestjs/cqrs";
import { ListStepScriptRunsQuery } from "@repo/core/modules/script/queries/list-step-script-runs/list-step-script-runs.query";
import type { ListStepScriptRunsResponseDto } from "@repo/core/modules/script/queries/list-step-script-runs/list-step-script-runs.response.dto";
import { StepScriptViewService } from "@repo/core/modules/script/services/step-script/step-script-view.service";

@QueryHandler(ListStepScriptRunsQuery)
@Injectable()
export class ListStepScriptRunsQueryHandler implements IQueryHandler<ListStepScriptRunsQuery> {
  public constructor(private readonly steps: StepScriptViewService) {}

  public async execute({
    props,
  }: ListStepScriptRunsQuery): Promise<ListStepScriptRunsResponseDto> {
    return { runs: await this.steps.runsOf(props.runId) };
  }
}
