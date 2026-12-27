import { Command } from "@nestjs/cqrs";
import type { UpdateAutomationInput } from "@repo/core/modules/automation/automation.service";
import type { SavedAutomationResponseDto } from "@repo/core/modules/automation/commands/create-automation/create-automation.response.dto";

export class UpdateAutomationCommand extends Command<SavedAutomationResponseDto> {
  public constructor(public readonly props: UpdateAutomationInput) {
    super();
  }
}
