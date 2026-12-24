import { Injectable } from "@nestjs/common";
import { type IQueryHandler, QueryHandler } from "@nestjs/cqrs";
import { GetFlowDeletionQuery } from "@repo/core/modules/flow/queries/get-flow-deletion/get-flow-deletion.query";
import type { FlowDeletionResponseDto } from "@repo/core/modules/flow/queries/get-flow-deletion/get-flow-deletion.response.dto";
import { FlowDeletionService } from "@repo/core/modules/flow/services/flow-deletion/flow-deletion.service";

@QueryHandler(GetFlowDeletionQuery)
@Injectable()
export class GetFlowDeletionQueryHandler implements IQueryHandler<GetFlowDeletionQuery> {
  public constructor(private readonly deletions: FlowDeletionService) {}

  public execute({
    props,
  }: GetFlowDeletionQuery): Promise<FlowDeletionResponseDto | null> {
    return this.deletions.listed(props.id);
  }
}
