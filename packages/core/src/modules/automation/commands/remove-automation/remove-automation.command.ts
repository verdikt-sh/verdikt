import { Command } from "@nestjs/cqrs";
import type { RemovedAutomationResponseDto } from "@repo/core/modules/automation/commands/remove-automation/remove-automation.response.dto";

export class RemoveAutomationCommand extends Command<RemovedAutomationResponseDto> {
  public constructor(public readonly props: { id: string }) {
    super();
  }
}
