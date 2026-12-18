import { Injectable } from "@nestjs/common";
import { type IQueryHandler, QueryHandler } from "@nestjs/cqrs";
import { GetStepScriptRunQuery } from "@repo/core/modules/script/queries/get-step-script-run/get-step-script-run.query";
import type { GetStepScriptRunResponseDto } from "@repo/core/modules/script/queries/get-step-script-run/get-step-script-run.response.dto";
import { StepScriptViewService } from "@repo/core/modules/script/services/step-script/step-script-view.service";

@QueryHandler(GetStepScriptRunQuery)
@Injectable()
export class GetStepScriptRunQueryHandler implements IQueryHandler<GetStepScriptRunQuery> {
  public constructor(private readonly steps: StepScriptViewService) {}

  public execute({
    props,
  }: GetStepScriptRunQuery): Promise<GetStepScriptRunResponseDto | null> {
    return this.steps.view(props);
  }
}
