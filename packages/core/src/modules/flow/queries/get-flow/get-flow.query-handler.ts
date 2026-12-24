import { Injectable } from "@nestjs/common";
import { type IQueryHandler, QueryHandler } from "@nestjs/cqrs";
import { GetFlowQuery } from "@repo/core/modules/flow/queries/get-flow/get-flow.query";
import type { FlowDetailResponseDto } from "@repo/core/modules/flow/queries/get-flow/get-flow.response.dto";
import { FlowCatalogService } from "@repo/core/modules/flow/services/flow-catalog/flow-catalog.service";
import { FlowNewService } from "@repo/core/modules/flow/services/flow-new/flow-new.service";

@QueryHandler(GetFlowQuery)
@Injectable()
export class GetFlowQueryHandler implements IQueryHandler<GetFlowQuery> {
  public constructor(
    private readonly catalog: FlowCatalogService,
    private readonly newFlows: FlowNewService,
  ) {}

  public async execute({
    props: { id },
  }: GetFlowQuery): Promise<FlowDetailResponseDto | null> {
    const [flow, newIds] = await Promise.all([
      this.catalog.get(id),
      this.newFlows.ids(),
    ]);
    return flow === null ? null : { ...flow, isNew: newIds.has(id) };
  }
}
