import { Injectable } from "@nestjs/common";
import { type IQueryHandler, QueryHandler } from "@nestjs/cqrs";
import { AgentAccountService } from "@repo/core/modules/agent-account/agent-account.service";
import { GetSpaceChangeFactsQuery } from "@repo/core/modules/agent-account/queries/get-space-change-facts/get-space-change-facts.query";
import type { GetSpaceChangeFactsResponseDto } from "@repo/core/modules/agent-account/queries/get-space-change-facts/get-space-change-facts.response.dto";

@QueryHandler(GetSpaceChangeFactsQuery)
@Injectable()
export class GetSpaceChangeFactsQueryHandler implements IQueryHandler<GetSpaceChangeFactsQuery> {
  public constructor(private readonly accounts: AgentAccountService) {}

  public execute({
    props,
  }: GetSpaceChangeFactsQuery): Promise<GetSpaceChangeFactsResponseDto> {
    return this.accounts.changeFacts(props);
  }
}
