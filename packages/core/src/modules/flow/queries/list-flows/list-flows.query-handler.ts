import { Injectable } from "@nestjs/common";
import { type IQueryHandler, QueryHandler } from "@nestjs/cqrs";
import { FlowProblemVO } from "@repo/core/modules/flow/domain/flow-problem/flow-problem.vo";
import { FlowService } from "@repo/core/modules/flow/flow.service";
import { ListFlowsQuery } from "@repo/core/modules/flow/queries/list-flows/list-flows.query";
import type { ListFlowsResponseDto } from "@repo/core/modules/flow/queries/list-flows/list-flows.response.dto";

@QueryHandler(ListFlowsQuery)
@Injectable()
export class ListFlowsQueryHandler implements IQueryHandler<ListFlowsQuery> {
  public constructor(private readonly flows: FlowService) {}

  public async execute(query: ListFlowsQuery): Promise<ListFlowsResponseDto> {
    const flows = await this.flows.list(query.props.repoId);
    return {
      flows: flows.map(({ ref, definition, problem, draft }) => ({
        id: `${ref.level}:${ref.repoPath ?? ""}:${ref.name}`,
        token: `/${ref.name}`,
        name: ref.name,
        description: definition?.description ?? null,
        level: ref.level,
        repoPath: ref.repoPath,
        stepCount: definition?.steps.length ?? 0,
        launchable: problem === null,
        problem: problem === null ? null : new FlowProblemVO(problem).summary(),
        draft,
      })),
    };
  }
}
