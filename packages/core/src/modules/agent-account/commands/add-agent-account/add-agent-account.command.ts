import { Command } from "@nestjs/cqrs";
import type { AddAgentAccountResponseDto } from "@repo/core/modules/agent-account/commands/add-agent-account/add-agent-account.response.dto";
import type { AddAgentAccountInput } from "@repo/core/modules/agent-account/domain/agent-account.types";

export class AddAgentAccountCommand extends Command<AddAgentAccountResponseDto> {
  public constructor(public readonly props: AddAgentAccountInput) {
    super();
  }
}
