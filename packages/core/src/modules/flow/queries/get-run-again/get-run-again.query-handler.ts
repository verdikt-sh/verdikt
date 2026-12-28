import { Injectable } from "@nestjs/common";
import { type IQueryHandler, QueryHandler } from "@nestjs/cqrs";
import { FlowNotFoundException } from "@repo/core/modules/flow/domain/flow/flow.exceptions";
import type { FlowLaunch } from "@repo/core/modules/flow/domain/flow/flow.types";
import { FlowService } from "@repo/core/modules/flow/flow.service";
import {
  GetRunAgainQuery,
  type GetRunAgainResult,
} from "@repo/core/modules/flow/queries/get-run-again/get-run-again.query";
import { FlowRunAgainService } from "@repo/core/modules/flow/services/flow-run-again/flow-run-again.service";
import type { ExpandInput } from "@repo/core/modules/flow/services/flow-start-check/flow-start.types";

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
    const input = await this.again.expandOf(run, { from, goal: null });
    const launch = await this.launchOf(input);
    const broken =
      launch === null ? await this.again.brokenAt(run, input) : null;
    return this.again.view(run, { launch, broken, from, input });
  }

  private async launchOf(input: ExpandInput): Promise<FlowLaunch | null> {
    try {
      return await this.flows.previewed(input);
    } catch (error) {
      if (error instanceof FlowNotFoundException) {
        return null;
      }
      throw error;
    }
  }
}
