import { Injectable } from "@nestjs/common";
import { CommandHandler, type ICommandHandler } from "@nestjs/cqrs";
import { AutomationService } from "@repo/core/modules/automation/automation.service";
import { TrustTriggerToolCommand } from "@repo/core/modules/automation/commands/trust-trigger-tool/trust-trigger-tool.command";
import type { TrustTriggerToolResponseDto } from "@repo/core/modules/automation/commands/trust-trigger-tool/trust-trigger-tool.response.dto";

@CommandHandler(TrustTriggerToolCommand)
@Injectable()
export class TrustTriggerToolCommandHandler implements ICommandHandler<TrustTriggerToolCommand> {
  public constructor(private readonly automations: AutomationService) {}

  public execute(
    command: TrustTriggerToolCommand,
  ): Promise<TrustTriggerToolResponseDto> {
    return this.automations.trustTool(command.props);
  }
}
