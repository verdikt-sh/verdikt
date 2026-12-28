import { Injectable } from "@nestjs/common";
import { type IQueryHandler, QueryHandler } from "@nestjs/cqrs";
import {
  FlowService,
  type PreparedStart,
} from "@repo/core/modules/flow/flow.service";
import { PrepareFlowQuery } from "@repo/core/modules/flow/queries/prepare-flow/prepare-flow.query";
import { FlowRunAgainService } from "@repo/core/modules/flow/services/flow-run-again/flow-run-again.service";

@QueryHandler(PrepareFlowQuery)
@Injectable()
export class PrepareFlowQueryHandler implements IQueryHandler<PrepareFlowQuery> {
  public constructor(
    private readonly flows: FlowService,
    private readonly again: FlowRunAgainService,
  ) {}

  public async execute(query: PrepareFlowQuery): Promise<PreparedStart> {
    return this.flows.prepare(await this.again.startOf(query.props));
  }
}
