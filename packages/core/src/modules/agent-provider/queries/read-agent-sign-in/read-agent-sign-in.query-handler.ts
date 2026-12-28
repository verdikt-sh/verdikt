import { Injectable } from "@nestjs/common";
import { type IQueryHandler, QueryHandler } from "@nestjs/cqrs";
import { AgentProviderService } from "@repo/core/modules/agent-provider/agent-provider.service";
import { ReadAgentSignInQuery } from "@repo/core/modules/agent-provider/queries/read-agent-sign-in/read-agent-sign-in.query";
import type { AgentSignInResponseDto } from "@repo/core/modules/agent-provider/queries/read-agent-sign-in/read-agent-sign-in.response.dto";

@QueryHandler(ReadAgentSignInQuery)
@Injectable()
export class ReadAgentSignInQueryHandler implements IQueryHandler<ReadAgentSignInQuery> {
  public constructor(private readonly agents: AgentProviderService) {}

  public async execute({
    props,
  }: ReadAgentSignInQuery): Promise<AgentSignInResponseDto> {
    const { signIn } = this.agents.get(props.agent);
    return signIn === null
      ? { state: "unknown", command: null }
      : { state: await signIn.state(), command: signIn.command };
  }
}
