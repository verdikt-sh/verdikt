import { Command } from "@nestjs/cqrs";
import type { CreateAutomationInput } from "@repo/core/modules/automation/automation.service";
import type { SavedAutomationResponseDto } from "@repo/core/modules/automation/commands/create-automation/create-automation.response.dto";

export class CreateAutomationCommand extends Command<SavedAutomationResponseDto> {
  public constructor(public readonly props: CreateAutomationInput) {
    super();
  }
}
