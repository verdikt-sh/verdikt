import { Injectable } from "@nestjs/common";
import { type IQueryHandler, QueryHandler } from "@nestjs/cqrs";
import { GetFlowQuery } from "@repo/core/modules/flow/queries/get-flow/get-flow.query";
import type { FlowDetailResponseDto } from "@repo/core/modules/flow/queries/get-flow/get-flow.response.dto";
import { FlowCatalogService } from "@repo/core/modules/flow/services/flow-catalog/flow-catalog.service";

@QueryHandler(GetFlowQuery)
@Injectable()
export class GetFlowQueryHandler implements IQueryHandler<GetFlowQuery> {
  public constructor(private readonly catalog: FlowCatalogService) {}

  public execute(query: GetFlowQuery): Promise<FlowDetailResponseDto | null> {
    return this.catalog.get(query.props.id);
  }
}
