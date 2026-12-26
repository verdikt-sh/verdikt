import { Injectable } from "@nestjs/common";
import { type IQueryHandler, QueryHandler } from "@nestjs/cqrs";
import { GetRestartCodeQuery } from "@repo/core/modules/flow/queries/get-restart-code/get-restart-code.query";
import type { GetRestartCodeResponseDto } from "@repo/core/modules/flow/queries/get-restart-code/get-restart-code.response.dto";
import { FlowRunReturnService } from "@repo/core/modules/flow/services/flow-run-return/flow-run-return.service";

@QueryHandler(GetRestartCodeQuery)
@Injectable()
export class GetRestartCodeQueryHandler implements IQueryHandler<GetRestartCodeQuery> {
  public constructor(private readonly returns: FlowRunReturnService) {}

  public execute({
    props,
  }: GetRestartCodeQuery): Promise<GetRestartCodeResponseDto> {
    return this.returns.restartView(props);
  }
}
