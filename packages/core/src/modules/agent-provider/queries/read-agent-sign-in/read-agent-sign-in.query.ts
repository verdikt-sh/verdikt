import { Query } from "@nestjs/cqrs";
import type { AgentSignInResponseDto } from "@repo/core/modules/agent-provider/queries/read-agent-sign-in/read-agent-sign-in.response.dto";

export interface ReadAgentSignInProps {
  agent: string;
}

export class ReadAgentSignInQuery extends Query<AgentSignInResponseDto> {
  public constructor(public readonly props: ReadAgentSignInProps) {
    super();
  }
}
