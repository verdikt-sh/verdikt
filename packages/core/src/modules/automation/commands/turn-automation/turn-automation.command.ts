import { Command } from "@nestjs/cqrs";
import type { TurnAutomationInput } from "@repo/core/modules/automation/automation.service";
import type { AutomationDetailResponseDto } from "@repo/core/modules/automation/queries/get-automation/get-automation.response.dto";

export class TurnAutomationCommand extends Command<AutomationDetailResponseDto | null> {
  public constructor(public readonly props: TurnAutomationInput) {
    super();
  }
}
