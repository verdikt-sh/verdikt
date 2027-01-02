import { Injectable } from "@nestjs/common";
import { CommandHandler, type ICommandHandler } from "@nestjs/cqrs";
import { AutomationService } from "@repo/core/modules/automation/automation.service";
import { ResumeTriggerCommand } from "@repo/core/modules/automation/commands/resume-trigger/resume-trigger.command";
import type { AutomationDetailResponseDto } from "@repo/core/modules/automation/queries/get-automation/get-automation.response.dto";

@CommandHandler(ResumeTriggerCommand)
@Injectable()
export class ResumeTriggerCommandHandler implements ICommandHandler<ResumeTriggerCommand> {
  public constructor(private readonly automations: AutomationService) {}

  public execute(
    command: ResumeTriggerCommand,
  ): Promise<AutomationDetailResponseDto | null> {
    return this.automations.resume(command.props.id);
  }
}
