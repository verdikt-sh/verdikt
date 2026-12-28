import { Query } from "@nestjs/cqrs";
import type { FindAgentResponseDto } from "@repo/core/modules/agent-provider/queries/find-agent/find-agent.response.dto";

export interface FindAgentProps {
  agent: string;
}

export class FindAgentQuery extends Query<FindAgentResponseDto> {
  public constructor(public readonly props: FindAgentProps) {
    super();
  }
}
