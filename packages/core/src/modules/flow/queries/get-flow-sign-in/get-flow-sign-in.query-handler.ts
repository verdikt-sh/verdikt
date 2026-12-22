import { Injectable } from "@nestjs/common";
import { type IQueryHandler, QueryHandler } from "@nestjs/cqrs";
import { FlowService } from "@repo/core/modules/flow/flow.service";
import { GetFlowSignInQuery } from "@repo/core/modules/flow/queries/get-flow-sign-in/get-flow-sign-in.query";
import { FlowRunAgainService } from "@repo/core/modules/flow/services/flow-run-again/flow-run-again.service";

@QueryHandler(GetFlowSignInQuery)
@Injectable()
export class GetFlowSignInQueryHandler implements IQueryHandler<GetFlowSignInQuery> {
  public constructor(
    private readonly flows: FlowService,
    private readonly again: FlowRunAgainService,
  ) {}

  public async execute({
    props: { start, server },
  }: GetFlowSignInQuery): Promise<boolean> {
    return this.flows.signInSettled({
      ...(await this.again.startOf(start)),
      server,
    });
  }
}
