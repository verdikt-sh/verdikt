import { Injectable } from "@nestjs/common";
import { type IQueryHandler, QueryHandler } from "@nestjs/cqrs";
import { GetWorkFromQuery } from "@repo/core/modules/flow/queries/get-work-from/get-work-from.query";
import type { GetWorkFromResponseDto } from "@repo/core/modules/flow/queries/get-work-from/get-work-from.response.dto";
import { FlowRunReturnService } from "@repo/core/modules/flow/services/flow-run-return/flow-run-return.service";

@QueryHandler(GetWorkFromQuery)
@Injectable()
export class GetWorkFromQueryHandler implements IQueryHandler<GetWorkFromQuery> {
  public constructor(private readonly returns: FlowRunReturnService) {}

  public execute({ props }: GetWorkFromQuery): Promise<GetWorkFromResponseDto> {
    return this.returns.workView(props);
  }
}
