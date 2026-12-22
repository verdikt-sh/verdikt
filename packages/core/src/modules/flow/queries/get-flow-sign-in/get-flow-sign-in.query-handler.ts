import { Injectable } from "@nestjs/common";
import { type IQueryHandler, QueryHandler } from "@nestjs/cqrs";
import { FlowService } from "@repo/core/modules/flow/flow.service";
import { GetFlowSignInQuery } from "@repo/core/modules/flow/queries/get-flow-sign-in/get-flow-sign-in.query";

@QueryHandler(GetFlowSignInQuery)
@Injectable()
export class GetFlowSignInQueryHandler implements IQueryHandler<GetFlowSignInQuery> {
  public constructor(private readonly flows: FlowService) {}

  public execute(query: GetFlowSignInQuery): Promise<boolean> {
    return this.flows.signInSettled(query.props);
  }
}
