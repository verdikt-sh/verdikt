import { Injectable } from "@nestjs/common";
import { type IQueryHandler, QueryHandler } from "@nestjs/cqrs";
import { ListFlowGroupsQuery } from "@repo/core/modules/flow/queries/list-flow-groups/list-flow-groups.query";
import type { ListFlowGroupsResponseDto } from "@repo/core/modules/flow/queries/list-flow-groups/list-flow-groups.response.dto";
import { FlowCatalogService } from "@repo/core/modules/flow/services/flow-catalog/flow-catalog.service";
import { FlowNewService } from "@repo/core/modules/flow/services/flow-new/flow-new.service";

@QueryHandler(ListFlowGroupsQuery)
@Injectable()
export class ListFlowGroupsQueryHandler implements IQueryHandler<ListFlowGroupsQuery> {
  public constructor(
    private readonly catalog: FlowCatalogService,
    private readonly newFlows: FlowNewService,
  ) {}

  public async execute(): Promise<ListFlowGroupsResponseDto> {
    return { groups: await this.catalog.groups(await this.newFlows.ids()) };
  }
}
