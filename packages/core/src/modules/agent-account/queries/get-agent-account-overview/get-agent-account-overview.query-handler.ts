import { Injectable } from "@nestjs/common";
import { type IQueryHandler, QueryHandler } from "@nestjs/cqrs";
import { AgentAccountService } from "@repo/core/modules/agent-account/agent-account.service";
import { GetAgentAccountOverviewQuery } from "@repo/core/modules/agent-account/queries/get-agent-account-overview/get-agent-account-overview.query";
import type { GetAgentAccountOverviewResponseDto } from "@repo/core/modules/agent-account/queries/get-agent-account-overview/get-agent-account-overview.response.dto";

@QueryHandler(GetAgentAccountOverviewQuery)
@Injectable()
export class GetAgentAccountOverviewQueryHandler implements IQueryHandler<GetAgentAccountOverviewQuery> {
  public constructor(private readonly accounts: AgentAccountService) {}

  public execute({
    input,
  }: GetAgentAccountOverviewQuery): Promise<GetAgentAccountOverviewResponseDto> {
    return this.accounts.overview(input);
  }
}
