import { Injectable } from "@nestjs/common";
import { type IQueryHandler, QueryHandler } from "@nestjs/cqrs";
import { FlowProblemVO } from "@repo/core/modules/flow/domain/flow-problem/flow-problem.vo";
import { LaunchAskDomainService } from "@repo/core/modules/flow/domain/services/launch-ask/launch-ask.domain-service";
import { FlowService } from "@repo/core/modules/flow/flow.service";
import { ListFlowsQuery } from "@repo/core/modules/flow/queries/list-flows/list-flows.query";
import type { ListFlowsResponseDto } from "@repo/core/modules/flow/queries/list-flows/list-flows.response.dto";
import { FlowEntryService } from "@repo/core/modules/flow/services/flow-entry/flow-entry.service";

@QueryHandler(ListFlowsQuery)
@Injectable()
export class ListFlowsQueryHandler implements IQueryHandler<ListFlowsQuery> {
  public constructor(
    private readonly flows: FlowService,
    private readonly entries: FlowEntryService,
    private readonly asks: LaunchAskDomainService,
  ) {}

  public async execute(query: ListFlowsQuery): Promise<ListFlowsResponseDto> {
    const { flows, locals } = await this.flows.list(query.props.repoId);
    return {
      flows: flows.map((flow) => {
        const { ref, definition, problem } = flow;
        const id = this.entries.idOf(ref);
        return {
          id,
          token: `/${ref.name}`,
          name: ref.name,
          description: definition?.description ?? null,
          level: ref.level,
          repoPath: ref.repoPath,
          stepCount: definition?.steps.length ?? 0,
          launchAsk: this.asks.askOf({
            inputs: definition?.inputs ?? [],
            steps: definition?.steps ?? [],
          }),
          onCheckout: definition?.onCheckout === true,
          launchable: problem === null,
          problem:
            problem === null ? null : new FlowProblemVO(problem).summary(),
          local: this.entries.localCopyOf(flow, locals.get(id) ?? null),
        };
      }),
    };
  }
}
