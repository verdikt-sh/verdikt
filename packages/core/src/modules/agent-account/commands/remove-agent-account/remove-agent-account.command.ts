import { Command } from "@nestjs/cqrs";
import type { AgentAccountInput } from "@repo/core/modules/agent-account/domain/agent-account.types";

export class RemoveAgentAccountCommand extends Command<void> {
  public constructor(public readonly props: AgentAccountInput) {
    super();
  }
}
