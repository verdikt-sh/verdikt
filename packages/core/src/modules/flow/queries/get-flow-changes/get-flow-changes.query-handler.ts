import { Injectable } from "@nestjs/common";
import { type IQueryHandler, QueryHandler } from "@nestjs/cqrs";
import { GetFlowChangesQuery } from "@repo/core/modules/flow/queries/get-flow-changes/get-flow-changes.query";
import type { FlowChangesResponseDto } from "@repo/core/modules/flow/queries/get-flow-changes/get-flow-changes.response.dto";
import { FlowChangesService } from "@repo/core/modules/flow/services/flow-changes/flow-changes.service";

@QueryHandler(GetFlowChangesQuery)
@Injectable()
export class GetFlowChangesQueryHandler implements IQueryHandler<GetFlowChangesQuery> {
  public constructor(private readonly changes: FlowChangesService) {}

  public execute({
    props,
  }: GetFlowChangesQuery): Promise<FlowChangesResponseDto | null> {
    return this.changes.of(props.id);
  }
}
