import { Injectable } from "@nestjs/common";
import { type IQueryHandler, QueryHandler } from "@nestjs/cqrs";
import { ListFlowExamplesQuery } from "@repo/core/modules/flow/queries/list-flow-examples/list-flow-examples.query";
import type { ListFlowExamplesResponseDto } from "@repo/core/modules/flow/queries/list-flow-examples/list-flow-examples.response.dto";
import { FlowExampleService } from "@repo/core/modules/flow/services/flow-example/flow-example.service";

@QueryHandler(ListFlowExamplesQuery)
@Injectable()
export class ListFlowExamplesQueryHandler implements IQueryHandler<ListFlowExamplesQuery> {
  public constructor(private readonly examples: FlowExampleService) {}

  public async execute({
    props,
  }: ListFlowExamplesQuery): Promise<ListFlowExamplesResponseDto> {
    return { examples: await this.examples.listed(props.repoId) };
  }
}
