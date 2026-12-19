import { Injectable } from "@nestjs/common";
import { type IQueryHandler, QueryHandler } from "@nestjs/cqrs";
import { GetNewFlowQuery } from "@repo/core/modules/flow/queries/get-new-flow/get-new-flow.query";
import type { NewFlowResponseDto } from "@repo/core/modules/flow/queries/get-new-flow/get-new-flow.response.dto";
import { FlowNewService } from "@repo/core/modules/flow/services/flow-new/flow-new.service";

@QueryHandler(GetNewFlowQuery)
@Injectable()
export class GetNewFlowQueryHandler implements IQueryHandler<GetNewFlowQuery> {
  public constructor(private readonly newFlows: FlowNewService) {}

  public execute({
    props,
  }: GetNewFlowQuery): Promise<NewFlowResponseDto | null> {
    return this.newFlows.of(props.id);
  }
}
