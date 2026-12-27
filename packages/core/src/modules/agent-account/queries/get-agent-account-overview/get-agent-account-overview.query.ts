import { Query } from "@nestjs/cqrs";
import type { AgentAccountOverviewInput } from "@repo/core/modules/agent-account/domain/agent-account.types";
import type { GetAgentAccountOverviewResponseDto } from "@repo/core/modules/agent-account/queries/get-agent-account-overview/get-agent-account-overview.response.dto";

export class GetAgentAccountOverviewQuery extends Query<GetAgentAccountOverviewResponseDto> {
  public constructor(public readonly input: AgentAccountOverviewInput) {
    super();
  }
}
