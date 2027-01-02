import { Injectable } from "@nestjs/common";
import { CommandHandler, type ICommandHandler } from "@nestjs/cqrs";
import { AutomationService } from "@repo/core/modules/automation/automation.service";
import { LookAtTriggerCommand } from "@repo/core/modules/automation/commands/look-at-trigger/look-at-trigger.command";
import type { AutomationDetailResponseDto } from "@repo/core/modules/automation/queries/get-automation/get-automation.response.dto";

@CommandHandler(LookAtTriggerCommand)
@Injectable()
export class LookAtTriggerCommandHandler implements ICommandHandler<LookAtTriggerCommand> {
  public constructor(private readonly automations: AutomationService) {}

  public execute(
    command: LookAtTriggerCommand,
  ): Promise<AutomationDetailResponseDto | null> {
    return this.automations.lookNow(command.props.id);
  }
}
