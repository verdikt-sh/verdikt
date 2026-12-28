import { Query } from "@nestjs/cqrs";
import type { ListAgentsResponseDto } from "@repo/core/modules/agent-provider/queries/list-agents/list-agents.response.dto";

export class ListAgentsQuery extends Query<ListAgentsResponseDto> {}
