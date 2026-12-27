import { Query } from "@nestjs/cqrs";
import type { GetAgentAccountOverviewResponseDto } from "@repo/core/modules/agent-account/queries/get-agent-account-overview/get-agent-account-overview.response.dto";

export class GetAgentAccountOverviewQuery extends Query<GetAgentAccountOverviewResponseDto> {}
