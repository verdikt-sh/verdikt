import { Injectable } from "@nestjs/common";
import { type IQueryHandler, QueryHandler } from "@nestjs/cqrs";
import { FlowService } from "@repo/core/modules/flow/flow.service";
import {
  GetRunAgainQuery,
  type GetRunAgainResult,
} from "@repo/core/modules/flow/queries/get-run-again/get-run-again.query";
import { FlowRunAgainService } from "@repo/core/modules/flow/services/flow-run-again/flow-run-again.service";

@QueryHandler(GetRunAgainQuery)
@Injectable()
export class GetRunAgainQueryHandler implements IQueryHandler<GetRunAgainQuery> {
  public constructor(
    private readonly flows: FlowService,
    private readonly again: FlowRunAgainService,
  ) {}

  public async execute({
    props: { runId, from: asked },
  }: GetRunAgainQuery): Promise<GetRunAgainResult> {
    const run = await this.again.earlier(runId);
    const from = this.again.fromOf(run, asked);
    const launch = await this.flows.expand(
      await this.again.expandOf(run, { from, goal: null }),
    );
    return this.again.view(run, { launch, from });
  }
}
